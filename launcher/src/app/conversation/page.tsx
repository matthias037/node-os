"use client";

import React, { Suspense } from "react";
import { RequireAuth } from "@/components/auth/require-auth";
import { NodeWorkspace } from "@/components/conversation/node-workspace";

function ConversationContent() {
  // Le paramètre `?tab=gems` ne mène plus nulle part : la galerie a été
  // retirée, faute d'exister ailleurs que dans le stockage du navigateur.
  return <NodeWorkspace />;
}

export default function ConversationPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<NodeWorkspace />}>
        <ConversationContent />
      </Suspense>
    </RequireAuth>
  );
}
