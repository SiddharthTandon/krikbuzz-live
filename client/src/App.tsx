import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from "react-router";
import { AppBar } from "./components/AppBar";
import { AuthPage } from "./pages/Auth";
import { Home } from "./pages/Home";
import { MatchPage } from "./pages/Match";
import { ResultsPage } from "./pages/Results";

function MatchRedirect() {
  const { id } = useParams();
  return <Navigate to={`/match/${id}/live`} replace />;
}

function NotFound() {
  return (
    <>
      <AppBar back="/" />
      <main id="main" className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-display text-4xl font-bold">Out of the ground</h1>
        <p className="mt-2 text-muted">This page doesn't exist.</p>
        <Link to="/" className="mt-6 inline-block rounded-full bg-amber px-5 py-2.5 font-semibold text-amber-ink">
          Back to the match
        </Link>
      </main>
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-amber focus:px-3 focus:py-2 focus:text-amber-ink">
        Skip to content
      </a>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/results" element={<ResultsPage />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route path="/match/:id" element={<MatchRedirect />} />
        <Route path="/match/:id/:tab" element={<MatchPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
