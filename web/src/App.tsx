import { Navigate, Route, Routes } from 'react-router-dom';
import { useApp } from './ctx';
import { Login } from './pages/Login';
import { Layout } from './pages/Layout';
import { Dashboard } from './pages/Dashboard';
import { Assets } from './pages/Assets';
import { AssetDetail } from './pages/AssetDetail';
import { Risks } from './pages/Risks';
import { RiskDetail } from './pages/RiskDetail';
import { Controls } from './pages/Controls';
import { ControlDetail } from './pages/ControlDetail';
import { Catalogs } from './pages/Catalogs';
import { Measures } from './pages/Measures';
import { MasterData } from './pages/MasterData';
import { Admin } from './pages/Admin';
import { AiSettings } from './pages/AiSettings';
import { Matrix } from './pages/Matrix';
import { Interviews } from './pages/Interviews';
import { AssessmentDetail, Assessments } from './pages/Assessments';
import { ConsolidationDetail } from './pages/AssessmentConsolidation';
import { InterviewMask } from './pages/InterviewMask';
import { ChecklistEditor } from './pages/ChecklistEditor';
import { HazardMatrix } from './pages/Matrices';
import { BiaDetail, BiaList } from './pages/Bia';
import { Settings } from './pages/Settings';
import { UiProvider } from './ui';

export function App() {
  const { me } = useApp();
  if (!me) return <Routes><Route path="*" element={<Login />} /></Routes>;
  return (
    <UiProvider>
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/schutzobjekte" element={<Assets />} />
        <Route path="/schutzobjekte/:id" element={<AssetDetail />} />
        <Route path="/risiken" element={<Risks />} />
        <Route path="/risiken/:id" element={<RiskDetail />} />
        <Route path="/bia" element={<BiaList />} />
        <Route path="/bia/:id" element={<BiaDetail />} />
        <Route path="/controls" element={<Controls />} />
        <Route path="/controls/:id" element={<ControlDetail />} />
        <Route path="/kataloge" element={<Catalogs />} />
        <Route path="/erfuellungsmatrix" element={<Matrix />} />
        <Route path="/umsetzung" element={<Navigate to="/erfuellungsmatrix" replace />} />
        <Route path="/assessments" element={<Assessments />} />
        <Route path="/assessments/t/:tab" element={<Assessments />} />
        <Route path="/assessments/konsolidierung/:cid" element={<ConsolidationDetail />} />
        <Route path="/assessments/:id" element={<AssessmentDetail />} />
        <Route path="/assessments/:id/punkt" element={<InterviewMask />} />
        <Route path="/assessments/:id/:tab" element={<AssessmentDetail />} />
        <Route path="/interviews" element={<Interviews />} />
        <Route path="/interviews/t/:tab" element={<Interviews />} />
        <Route path="/interviews/:id" element={<InterviewMask />} />
        <Route path="/checklisten/:id" element={<ChecklistEditor />} />
        <Route path="/gefaehrdungsmatrix" element={<HazardMatrix />} />
        <Route path="/massnahmen" element={<Measures />} />
        <Route path="/stammdaten/:tab?" element={<MasterData />} />
        <Route path="/einstellungen/:tab?" element={<Settings />} />
        <Route path="/verwaltung" element={<Admin />} />
        <Route path="/verwaltung/ki" element={<AiSettings />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Layout>
    </UiProvider>
  );
}
