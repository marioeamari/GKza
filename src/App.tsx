import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'

import { AppLayout } from '@/components/AppLayout'
import { ProtectedRoute, PublicOnlyRoute } from '@/components/ProtectedRoute'
import { LoadingState } from '@/components/LoadingState'

// Telas de login/auth e AppLayout ficam estáticos (bundle inicial);
// todas as demais páginas entram no bundle principal via lazy (code splitting).
const Cadastros = lazy(() => import('@/pages/Cadastros'))
const Categorias = lazy(() => import('@/pages/Categorias'))
const Configuracoes = lazy(() => import('@/pages/Configuracoes'))
const Dizimos = lazy(() => import('@/pages/Dizimos'))
const Contas = lazy(() => import('@/pages/Contas'))
const Inicio = lazy(() => import('@/pages/Inicio'))
const Dashboard = lazy(() => import('@/pages/Dashboard'))
const Despesas = lazy(() => import('@/pages/Despesas'))
const Empresas = lazy(() => import('@/pages/Empresas'))
const Fornecedores = lazy(() => import('@/pages/Fornecedores'))
const Insumos = lazy(() => import('@/pages/Insumos'))
const Receitas = lazy(() => import('@/pages/Receitas'))
const EntradaRapida = lazy(() => import('@/pages/EntradaRapida'))
const Lancamentos = lazy(() => import('@/pages/Lancamentos'))
const Marketplaces = lazy(() => import('@/pages/Marketplaces'))
const NotFound = lazy(() => import('@/pages/NotFound'))
const Pendentes = lazy(() => import('@/pages/Pendentes'))
const Pessoas = lazy(() => import('@/pages/Pessoas'))
const MetasAgendaHub = lazy(() => import('@/pages/MetasAgendaHub'))
const HabitosRotinas = lazy(() => import('@/pages/HabitosRotinas'))
const Agenda = lazy(() => import('@/pages/Agenda'))
const ProjetosTarefas = lazy(() => import('@/pages/ProjetosTarefas'))
const PrecificacaoHub = lazy(() => import('@/pages/precificacao/PrecificacaoHub'))
const PrecificacaoDashboard = lazy(() => import('@/pages/precificacao/PrecificacaoDashboard'))
const PrecificacaoComparar = lazy(() => import('@/pages/precificacao/PrecificacaoComparar'))
const PrecificacaoCanais = lazy(() => import('@/pages/precificacao/PrecificacaoCanais'))
const PrecificacaoProdutos = lazy(() => import('@/pages/precificacao/PrecificacaoProdutos'))
const PrecificacaoAprovados = lazy(() => import('@/pages/precificacao/PrecificacaoAprovados'))
const TriagemProdutosPage = lazy(() => import('@/pages/precificacao/TriagemProdutosPage'))
const RoteiroTriagemPage = lazy(() => import('@/pages/precificacao/RoteiroTriagemPage'))
const CodigosSkuPage = lazy(() => import('@/pages/precificacao/CodigosSkuPage'))
const ComposicaoProdutosPage = lazy(() => import('@/pages/ComposicaoProdutosPage'))
const PrecificacaoOrcamentos = lazy(() => import('@/pages/precificacao/PrecificacaoOrcamentos'))
const PrecificacaoClientes = lazy(() => import('@/pages/precificacao/PrecificacaoClientes'))
const PrecificacaoOrcamentoForm = lazy(
  () => import('@/pages/precificacao/PrecificacaoOrcamentoForm'),
)
const PrecificacaoOrcamentoDetalhes = lazy(
  () => import('@/pages/precificacao/PrecificacaoOrcamentoDetalhes'),
)
const OrcamentoPublicoPage = lazy(() => import('@/pages/precificacao/OrcamentoPublicoPage'))
const SeparacaoKitsPage = lazy(() => import('@/pages/expedicao/SeparacaoKitsPage'))
const TemasModelosPage = lazy(() => import('@/pages/expedicao/TemasModelosPage'))
const RegrasComposicaoPage = lazy(() => import('@/pages/expedicao/RegrasComposicaoPage'))
const PedidosPersonalizadosPage = lazy(() => import('@/pages/expedicao/PedidosPersonalizadosPage'))
const HistoricoSeparacaoPage = lazy(() => import('@/pages/expedicao/HistoricoSeparacaoPage'))
// Autenticação: estática de propósito (primeira tela que o usuário vê).
import ConfirmEmail from '@/pages/auth/ConfirmEmail'
import ForgotPassword from '@/pages/auth/ForgotPassword'
import Login from '@/pages/auth/Login'
import ResetPassword from '@/pages/auth/ResetPassword'
import Signup from '@/pages/auth/Signup'
import TokenAction from '@/pages/auth/TokenAction'
const DespesaRapida = lazy(() => import('@/pages/DespesaRapida'))
const LembreteRapidoPage = lazy(() => import('@/pages/LembreteRapidoPage'))
const MobileHubPage = lazy(() => import('@/pages/MobileHubPage'))
const DividasPage = lazy(() => import('@/pages/DividasPage'))
const ProducaoPage = lazy(() => import('@/pages/ProducaoPage'))
const LucroPage = lazy(() => import('@/pages/LucroPage'))
const LucroVendasPage = lazy(() => import('@/pages/LucroVendasPage'))
const FuncionariosPage = lazy(() => import('@/pages/FuncionariosPage'))
const FuncionarioPontoPage = lazy(() => import('@/pages/FuncionarioPontoPage'))

// Redirecionador auxiliar caso algum fluxo do Google bata direto no frontend
function GoogleCallbackRedirect() {
  const location = window.location
  return <Navigate to={`/configuracoes${location.search}`} replace />
}

// Links antigos de QR/token de estação (/funcionarios/ponto/<token>) caem aqui:
// a regra nova não usa token na URL, apenas o cabeçalho X-Estacao-Chave.
function RedirectPontoSemToken() {
  return <Navigate to="/funcionarios/ponto" replace />
}

export default function App() {
  return (
    <Suspense fallback={<LoadingState />}>
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<Login />} />
          <Route path="/cadastro" element={<Signup />} />
          <Route path="/esqueci-senha" element={<ForgotPassword />} />
          <Route path="/redefinir-senha" element={<ResetPassword />} />
        </Route>
        <Route path="/verificar-email" element={<TokenAction type="verification" />} />
        <Route path="/confirmar-email" element={<ConfirmEmail />} />
        {/* Página Pública do Orçamento via Token (sem login exigido) */}
        <Route path="/orcamento/p/:token" element={<OrcamentoPublicoPage />} />
        {/* Ponto Eletrônico — aparelho autorizado por X-Estacao-Chave (sem login exigido).
            Links antigos com token na URL (/funcionarios/ponto/:token) redirecionam. */}
        <Route path="/funcionarios/ponto/:token" element={<RedirectPontoSemToken />} />
        <Route path="/funcionarios/ponto" element={<FuncionarioPontoPage />} />
        {/* Rotas de segurança para callbacks do Google redirecionarem para /configuracoes sem cair em NotFound */}
        <Route path="/backend/v1/google/callback" element={<GoogleCallbackRedirect />} />
        <Route path="/google/callback" element={<GoogleCallbackRedirect />} />
        <Route path="/auth/google/callback" element={<GoogleCallbackRedirect />} />
        {/* Rotas exclusivas do Sub-app Móvel v2: Hub PWA, Lembrete Rápido e Despesa Rápida (login compartilhado) */}
        <Route element={<ProtectedRoute />}>
          <Route path="/m" element={<MobileHubPage />} />
          <Route path="/app-movel" element={<Navigate to="/m" replace />} />
          <Route path="/lembrete-rapido" element={<LembreteRapidoPage />} />
          <Route path="/despesa-rapida" element={<DespesaRapida />} />
          <Route path="/entrada-rapida" element={<EntradaRapida />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route index element={<Inicio />} />
            {/* Fora do menu desde 24/12/2026: volta quando os dados estiverem confiáveis. */}
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/pendentes" element={<Pendentes />} />
            <Route path="/despesas" element={<Despesas />} />
            <Route path="/financeiro" element={<Navigate to="/despesas" replace />} />
            <Route path="/funcionarios" element={<FuncionariosPage />} />
            <Route path="/producao" element={<ProducaoPage />} />
            {/* ETAPA 6: lucro por venda (integração com o Bling). A tela mensal antiga fica em /lucro/antigo. */}
            <Route path="/lucro" element={<LucroVendasPage />} />
            <Route path="/lucro/antigo" element={<LucroPage />} />
            <Route path="/dividas" element={<DividasPage />} />
            <Route path="/receitas" element={<Receitas />} />
            <Route path="/lancamentos" element={<Lancamentos />} />
            <Route path="/contas" element={<Contas />} />
            <Route path="/dizimos" element={<Dizimos />} />
            <Route path="/categorias" element={<Categorias />} />
            <Route path="/marketplaces" element={<Marketplaces />} />
            <Route path="/cadastros" element={<Cadastros />} />
            <Route path="/cadastros/pessoas" element={<Pessoas />} />
            <Route path="/cadastros/empresas" element={<Empresas />} />
            <Route path="/cadastros/fornecedores" element={<Fornecedores />} />
            <Route
              path="/cadastros/insumos"
              element={<Navigate to="/composicao-produtos?aba=base" replace />}
            />
            <Route
              path="/insumos"
              element={<Navigate to="/composicao-produtos?aba=base" replace />}
            />
            <Route path="/empresas" element={<Empresas />} />
            <Route path="/pessoas" element={<Pessoas />} />
            <Route path="/fornecedores" element={<Fornecedores />} />
            <Route path="/precificacao" element={<PrecificacaoHub />} />
            <Route path="/precificacao/dashboard" element={<PrecificacaoDashboard />} />
            <Route path="/precificacao/comparar" element={<PrecificacaoComparar />} />
            <Route path="/precificacao/aprovados" element={<PrecificacaoAprovados />} />
            <Route path="/precificacao/canais" element={<PrecificacaoCanais />} />
            <Route path="/precificacao/produtos" element={<PrecificacaoProdutos />} />
            <Route path="/precificacao/triagem" element={<TriagemProdutosPage />} />
            <Route path="/precificacao/triagem/roteiro" element={<RoteiroTriagemPage />} />
            <Route path="/precificacao/codigos-sku" element={<CodigosSkuPage />} />
            <Route path="/composicao-produtos" element={<ComposicaoProdutosPage />} />
            <Route path="/produtos" element={<ComposicaoProdutosPage />} />
            <Route path="/precificacao/orcamentos" element={<PrecificacaoOrcamentos />} />{' '}
            <Route path="/precificacao/clientes" element={<PrecificacaoClientes />} />
            <Route path="/precificacao/orcamentos/novo" element={<PrecificacaoOrcamentoForm />} />
            <Route
              path="/precificacao/orcamentos/:id"
              element={<PrecificacaoOrcamentoDetalhes />}
            />
            <Route
              path="/precificacao/orcamentos/:id/editar"
              element={<PrecificacaoOrcamentoForm />}
            />
            <Route path="/expedicao" element={<Navigate to="/expedicao/separacao" replace />} />
            <Route path="/expedicao/separacao" element={<SeparacaoKitsPage />} />
            <Route path="/expedicao/temas-modelos" element={<TemasModelosPage />} />
            <Route path="/expedicao/regras" element={<RegrasComposicaoPage />} />
            <Route path="/expedicao/pedidos" element={<PedidosPersonalizadosPage />} />
            <Route path="/expedicao/historico" element={<HistoricoSeparacaoPage />} />
            <Route path="/metas-agenda" element={<MetasAgendaHub />} />
            <Route path="/habitos" element={<HabitosRotinas />} />
            <Route path="/agenda" element={<Agenda />} />
            <Route path="/projetos" element={<ProjetosTarefas />} />
            <Route path="/configuracoes" element={<Configuracoes />} />{' '}
          </Route>
        </Route>
        <Route path="/inicio" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  )
}
