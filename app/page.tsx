"use client";

import dynamic from "next/dynamic";

// 3D code is loaded only on the client.
const GameCanvas = dynamic(() => import("@/components/GameCanvas"), {
  ssr: false,
  loading: () => (
    <div style={{ display: "grid", placeItems: "center", height: "100vh" }}>
      Loading planet…
    </div>
  ),
});

export default function Page() {
  return <GameCanvas />;
}
