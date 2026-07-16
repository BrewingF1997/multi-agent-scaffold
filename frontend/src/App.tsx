import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AgentPage } from "./pages/Agent";
import { HomePage } from "./pages/Home";
import { SessionsPage } from "./pages/Sessions";
import { SettingsPage } from "./pages/Settings";
import { ProjectsPage } from "./pages/Projects";
import { ProjectFormPage } from "./pages/ProjectForm";
import { ProjectWorkspacePage } from "./pages/ProjectWorkspace";
import { ProjectTaskFormPage } from "./pages/ProjectTaskForm";
import { ProjectPlanPage } from "./pages/ProjectPlan";
import { ProjectTaskDetailPage } from "./pages/ProjectTaskDetail";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/agent" element={<AgentPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/new" element={<ProjectFormPage />} />
        <Route path="/projects/:projectId" element={<ProjectWorkspacePage />} />
        <Route path="/projects/:projectId/settings" element={<ProjectFormPage />} />
        <Route path="/projects/:projectId/tasks/new" element={<ProjectTaskFormPage />} />
        <Route path="/projects/:projectId/tasks/:taskId/edit" element={<ProjectTaskFormPage />} />
        <Route path="/projects/:projectId/tasks/:taskId/plan" element={<ProjectPlanPage />} />
        <Route path="/projects/:projectId/tasks/:taskId" element={<ProjectTaskDetailPage />} />
        <Route path="/sessions" element={<SessionsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
