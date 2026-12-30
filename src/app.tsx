import { Routes, Route } from "react-router-dom";
import TimerPage from "@/pages/TimerPage/TimerPage";
import { Layout } from "@/components/Layout";
import DashboardRoute from "@/components/DashboardRoute";
import MachineRoute from "@/components/MachineRoute";
import NotFoundPage from "@/pages/NotFoundPage/NotFoundPage";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<TimerPage />} />
        <Route path="dashboard" element={<DashboardRoute />} />
        <Route path="machines" element={<MachineRoute />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
