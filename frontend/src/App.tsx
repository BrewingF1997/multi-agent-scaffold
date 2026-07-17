import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AgentPage } from "./pages/Agent";
import { AgentCatalogPage } from "./pages/AgentCatalog";
import { AgentBuilderPage } from "./pages/AgentBuilder";
import { AgentDefinitionPage } from "./pages/AgentDefinition";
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
        <Route path="/agent" element={<AgentCatalogPage />} />
        <Route path="/agent/run" element={<AgentPage />} />
        <Route path="/agent/create" element={<AgentBuilderPage />} />
        <Route path="/agent/drafts/:draftId" element={<AgentBuilderPage />} />
        <Route path="/agent/definitions/:definitionId" element={<AgentDefinitionPage />} />
        <Route path="/agent/definitions/:definitionId/versions" element={<AgentDefinitionPage />} />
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
