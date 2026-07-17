from __future__ import annotations

import asyncio
import uuid

from app.agents.base import AgentContext, BaseAgent
from app.models import RunEvent, RunState, RunStatus, TaskSpec, TaskState, TaskStatus, utc_now
from app.presets import PresetLoader
from app.store import RunStore


class DagOrchestrator:
    def __init__(self, store: RunStore, presets: PresetLoader, agents: dict[str, BaseAgent]) -> None:
        self.store = store
        self.presets = presets
        self.agents = agents

    def create_run(self, prompt: str, preset_name: str = "test") -> RunState:
        preset = self.presets.load(preset_name)
        return self.create_dynamic_run(prompt, preset.name, preset.tasks)

    def create_dynamic_run(
        self,
        prompt: str,
        workflow_name: str,
        tasks: list[TaskSpec],
        final_task_id: str | None = None,
        config_snapshot: dict | None = None,
    ) -> RunState:
        self._validate(tasks)
        run = RunState(
            id=f"run-{uuid.uuid4().hex[:12]}",
            preset=workflow_name,
            prompt=prompt.strip(),
            tasks=[
                TaskState(
                    **task.model_dump(),
                    status=TaskStatus.waiting if task.depends_on else TaskStatus.pending,
                )
                for task in tasks
            ],
            final_task_id=final_task_id,
            config_snapshot=config_snapshot,
        )
        self.store.create(run)
        self._emit(run, "run.created", data={"preset": workflow_name, "tasks": [t.model_dump() for t in run.tasks]})
        return run

    async def execute(self, run_id: str) -> RunState:
        run = self._require_run(run_id)
        if run.status != RunStatus.pending:
            raise ValueError(f"Run cannot start from status: {run.status.value}")
        run.status = RunStatus.running
        self.store.save(run)
        layers = self._topological_layers(run.tasks)
        self._emit(run, "run.started", data={"total_layers": len(layers)})

        for layer_index, task_ids in enumerate(layers):
            self._emit(
                run,
                "layer.started",
                data={"layer": layer_index, "total_layers": len(layers), "tasks": task_ids},
            )
            await asyncio.gather(*(self._execute_task(run, task_id) for task_id in task_ids))
            self.store.save(run)

        failed = [task for task in run.tasks if task.status in {TaskStatus.failed, TaskStatus.blocked}]
        run.status = RunStatus.failed if failed else RunStatus.completed
        run.completed_at = utc_now()
        if failed:
            run.error = "; ".join(f"{task.id}: {task.error}" for task in failed)
        else:
            final_task = self._task(run, run.final_task_id) if run.final_task_id else run.tasks[-1]
            run.final_output = final_task.output
        self.store.save(run)
        self._emit(run, "run.completed", data={"status": run.status.value, "error": run.error})
        return run

    async def _execute_task(self, run: RunState, task_id: str) -> None:
        task = self._task(run, task_id)
        blocking = [
            dependency
            for dependency in task.depends_on
            if self._task(run, dependency).status != TaskStatus.completed
        ]
        if blocking:
            task.status = TaskStatus.blocked
            task.error = f"Blocked by incomplete dependencies: {', '.join(blocking)}"
            task.completed_at = utc_now()
            self.store.save(run)
            self._emit(task=task, run=run, event_type="task.blocked", data={"blocked_by": blocking})
            return

        agent = self.agents.get(task.agent_id)
        if agent is None:
            task.status = TaskStatus.failed
            task.error = f"Agent is not registered: {task.agent_id}"
            task.completed_at = utc_now()
            self.store.save(run)
            self._emit(task=task, run=run, event_type="task.failed", data={"error": task.error})
            return

        task.status = TaskStatus.running
        task.started_at = utc_now()
        self.store.save(run)
        self._emit(task=task, run=run, event_type="task.started", data={"role": agent.role})

        inputs = {
            name: self._task(run, source_id).output or ""
            for name, source_id in task.input_from.items()
        }
        try:
            result = await agent.run(
                AgentContext(
                    run_id=run.id,
                    task_id=task.id,
                    user_prompt=run.prompt,
                    inputs=inputs,
                    artifact_dir=self.store.artifact_dir(run.id),
                )
            )
            task.status = TaskStatus.completed
            task.output = result.output
            task.artifact = result.artifact_name
            self.store.persist_artifact(run.id, result.artifact_name)
            task.completed_at = utc_now()
            self._emit(
                task=task,
                run=run,
                event_type="task.completed",
                data={"artifact": result.artifact_name, "output": result.output},
            )
        except Exception as exc:
            task.status = TaskStatus.failed
            task.error = str(exc)
            task.completed_at = utc_now()
            self._emit(task=task, run=run, event_type="task.failed", data={"error": task.error})
        finally:
            self.store.save(run)

    def _emit(
        self,
        run: RunState,
        event_type: str,
        data: dict | None = None,
        task: TaskState | None = None,
    ) -> None:
        self.store.append_event(
            RunEvent(
                type=event_type,
                run_id=run.id,
                task_id=task.id if task else None,
                agent_id=task.agent_id if task else None,
                data=data or {},
            )
        )

    def _require_run(self, run_id: str) -> RunState:
        run = self.store.load(run_id)
        if run is None:
            raise FileNotFoundError(f"Run not found: {run_id}")
        return run

    @staticmethod
    def _task(run: RunState, task_id: str) -> TaskState:
        for task in run.tasks:
            if task.id == task_id:
                return task
        raise KeyError(f"Unknown task: {task_id}")

    @staticmethod
    def _validate(tasks: list[TaskSpec]) -> None:
        ids = {task.id for task in tasks}
        if len(ids) != len(tasks):
            raise ValueError("Task ids must be unique")
        for task in tasks:
            missing = set(task.depends_on) - ids
            if missing:
                raise ValueError(f"Task {task.id} has unknown dependencies: {sorted(missing)}")
            unknown_inputs = set(task.input_from.values()) - ids
            if unknown_inputs:
                raise ValueError(f"Task {task.id} has unknown input sources: {sorted(unknown_inputs)}")
        DagOrchestrator._topological_layers(tasks)

    @staticmethod
    def _topological_layers(tasks: list[TaskSpec] | list[TaskState]) -> list[list[str]]:
        indegree = {task.id: len(task.depends_on) for task in tasks}
        dependents: dict[str, list[str]] = {task.id: [] for task in tasks}
        for task in tasks:
            for dependency in task.depends_on:
                dependents[dependency].append(task.id)

        current = [task_id for task_id, degree in indegree.items() if degree == 0]
        layers: list[list[str]] = []
        processed = 0
        while current:
            layers.append(current)
            processed += len(current)
            following: list[str] = []
            for task_id in current:
                for dependent in dependents[task_id]:
                    indegree[dependent] -= 1
                    if indegree[dependent] == 0:
                        following.append(dependent)
            current = following
        if processed != len(tasks):
            raise ValueError("Preset task graph contains a cycle")
        return layers
