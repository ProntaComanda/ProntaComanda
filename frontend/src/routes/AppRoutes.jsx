import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import RotaProtegida from './RotaProtegida';
import AdminIndex from './AdminIndex';

import CardapioPublico from '../pages/publico/CardapioPublico';
import { Spinner } from '../components/ui';

// Telas de funcionário/admin carregam sob demanda (code splitting): o cliente que
// abre o cardápio pelo QR code, no 4G do celular, não baixa mais o dashboard, os
// gráficos e o resto do painel — só o cardápio. O cardápio público fica no bundle
// principal de propósito: é a tela que mais precisa abrir rápido.
const Login = lazy(() => import('../pages/Login'));

const DashboardAdmin = lazy(() => import('../pages/admin/Dashboard'));
const CardapioAdmin = lazy(() => import('../pages/admin/Cardapio'));
const MesasComandasAdmin = lazy(() => import('../pages/admin/MesasComandas'));
const CozinhaAdmin = lazy(() => import('../pages/admin/Cozinha'));
const FuncionariosAdmin = lazy(() => import('../pages/admin/Funcionarios'));
const EstoqueAdmin = lazy(() => import('../pages/admin/Estoque'));
const AuditoriaAdmin = lazy(() => import('../pages/admin/Auditoria'));

const PainelKDS = lazy(() => import('../pages/kds/PainelKDS'));

const MapaMesasFuncionarios = lazy(() => import('../pages/funcionarios/MapaMesas'));
const MesaFuncionarios = lazy(() => import('../pages/funcionarios/Mesa'));

function CarregandoTela() {
  return (
    <div className="flex min-h-screen items-center justify-center text-ink-soft">
      <Spinner label="Carregando" />
    </div>
  );
}

// Vitrine dos componentes base: só existe em desenvolvimento (npm run dev -> /ui-kit).
const UiKit = import.meta.env.DEV ? lazy(() => import('../pages/dev/UiKit')) : null;

// Constantes de módulo: mesma referência em todo render, evita re-executar
// efeitos que dependem desse array só porque o componente pai re-renderizou.
const PERFIS_FUNCIONARIOS = ['garcom', 'caixa', 'administrador'];
const PERFIS_KDS = ['cozinha', 'bar', 'administrador'];
const PERFIS_ADMIN_CAIXA = ['administrador', 'caixa'];
const PERFIS_ADMIN = ['administrador'];

export default function AppRoutes() {
  return (
    <Suspense fallback={<CarregandoTela />}>
    <Routes>
      <Route path="/login" element={<Login />} />

      {import.meta.env.DEV && (
        <Route
          path="/ui-kit"
          element={
            <Suspense fallback={null}>
              <UiKit />
            </Suspense>
          }
        />
      )}

      {/* "/" é o cardápio público (cliente não loga pra ver o cardápio).
          O acesso de funcionário/admin fica no botão "Entrar", que leva
          pra /login; de lá, destinoPosLogin() manda pro painel de cada
          perfil. Quem já está logado pode navegar pra / à vontade (por
          exemplo pra conferir o cardápio como o cliente vê). */}
      <Route path="/" element={<CardapioPublico />} />

      {/* Módulo Mobile (Atendimento e Salão) - garçom, mas caixa/admin também
          podem abrir mesa por aqui se precisarem (RF19/RF20) */}
      <Route element={<RotaProtegida perfisPermitidos={PERFIS_FUNCIONARIOS} />}>
        <Route path="/funcionarios" element={<MapaMesasFuncionarios />} />
        <Route path="/funcionarios/mesa/:mesaId" element={<MesaFuncionarios />} />
      </Route>

      {/* KDS standalone - RF01: cozinha e bar só veem isto, sem sidebar */}
      <Route element={<RotaProtegida perfisPermitidos={PERFIS_KDS} />}>
        <Route path="/kds" element={<PainelKDS />} />
      </Route>

      {/* Módulo Desktop (Administração e Caixa) - RF01 por rota */}
      <Route element={<RotaProtegida perfisPermitidos={PERFIS_ADMIN_CAIXA} />}>
        <Route path="/admin" element={<AdminIndex />} />
      </Route>

      <Route element={<RotaProtegida perfisPermitidos={PERFIS_ADMIN} />}>
        <Route path="/admin/dashboard" element={<DashboardAdmin />} />
        <Route path="/admin/cardapio" element={<CardapioAdmin />} />
        <Route path="/admin/funcionarios" element={<FuncionariosAdmin />} />
        <Route path="/admin/estoque" element={<EstoqueAdmin />} />
        <Route path="/admin/auditoria" element={<AuditoriaAdmin />} />
        {/* visão de supervisão do admin sobre o KDS, com sidebar */}
        <Route path="/admin/cozinha" element={<CozinhaAdmin />} />
      </Route>

      <Route element={<RotaProtegida perfisPermitidos={PERFIS_ADMIN_CAIXA} />}>
        <Route path="/admin/mesas" element={<MesasComandasAdmin />} />
      </Route>
    </Routes>
    </Suspense>
  );
}
