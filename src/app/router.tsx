import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { PageSkeleton } from '../components/feedback/Skeleton'
import { useHasData } from '../hooks/useSpendlyData'
import { AppShell } from './AppShell'

const WelcomePage = lazy(() =>
  import('../pages/welcome/WelcomePage').then((m) => ({ default: m.WelcomePage })),
)
const ParsingPage = lazy(() =>
  import('../pages/import/ParsingPage').then((m) => ({ default: m.ParsingPage })),
)
const ReviewPage = lazy(() =>
  import('../pages/import/ReviewPage').then((m) => ({ default: m.ReviewPage })),
)
const DashboardPage = lazy(() =>
  import('../pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const TransactionsPage = lazy(() =>
  import('../pages/transactions/TransactionsPage').then((m) => ({
    default: m.TransactionsPage,
  })),
)
const SubscriptionsPage = lazy(() =>
  import('../pages/subscriptions/SubscriptionsPage').then((m) => ({
    default: m.SubscriptionsPage,
  })),
)
const BudgetsPage = lazy(() =>
  import('../pages/budgets/BudgetsPage').then((m) => ({ default: m.BudgetsPage })),
)
const ImportsPage = lazy(() =>
  import('../pages/imports/ImportsPage').then((m) => ({ default: m.ImportsPage })),
)

function HomeRedirect() {
  const { data: hasData, status } = useHasData()
  if (status === 'loading') return <PageSkeleton />
  return <Navigate to={hasData ? '/dashboard' : '/welcome'} replace />
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route
            index
            element={
              <Suspense fallback={<PageSkeleton />}>
                <HomeRedirect />
              </Suspense>
            }
          />
          <Route
            path="/welcome"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <WelcomePage />
              </Suspense>
            }
          />
          <Route
            path="/import/:draftId"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <ParsingPage />
              </Suspense>
            }
          />
          <Route
            path="/import/:draftId/review"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <ReviewPage />
              </Suspense>
            }
          />
          <Route
            path="/dashboard"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <DashboardPage />
              </Suspense>
            }
          />
          <Route
            path="/transactions"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <TransactionsPage />
              </Suspense>
            }
          />
          <Route
            path="/subscriptions"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <SubscriptionsPage />
              </Suspense>
            }
          />
          <Route
            path="/budgets"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <BudgetsPage />
              </Suspense>
            }
          />
          <Route
            path="/imports"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <ImportsPage />
              </Suspense>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
