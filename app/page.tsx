"use client";

import dynamic from "next/dynamic";

const IntentPulse = dynamic(() => import("@/components/IntentPulse"), {
  ssr: false,
});

export default function Home() {
  return <IntentPulse />;
}
