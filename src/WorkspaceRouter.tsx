import { lazy, startTransition, Suspense, useEffect, useState } from "react";
import App from "./App";
const DrumPage = lazy(() => import("./DrumPage"));
const HummingPage = lazy(() => import("./HummingPage"));
export default function WorkspaceRouter() {
  const [route, setRoute] = useState(() => window.location.hash);
  useEffect(() => {
    const update = () => startTransition(() => setRoute(window.location.hash));
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const humming = route === "#/humming";
  return (
    <Suspense fallback={<p className="route-loading">正在打开{humming ? "哼唱" : "扒鼓"}工作台…</p>}>
      {humming ? <HummingPage /> : route === "#/drums" ? <DrumPage /> : <App />}
    </Suspense>
  );
}
