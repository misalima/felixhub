"use client";

import { Suspense, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { RoleGate } from "@/components/RoleGate";
import { TeacherDisplayNamesWorkspace } from "@/components/teachers/TeacherDisplayNamesWorkspace";
import { useUser } from "@/hooks/useUser";

export default function TeacherDisplayNamesPage() {
  const { user, loading } = useUser();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/hub/login");
  }, [user, loading, router]);

  if (loading || !user) {
    return (
      <div className="hub-app-background grid min-h-screen place-items-center">
        <Loader2 className="size-8 animate-spin text-sky-600" />
      </div>
    );
  }

  return (
    <RoleGate
      allowed={["admin", "gestor", "coordenador"]}
      fallback={<div className="grid min-h-screen place-items-center p-6 text-sm text-muted-foreground">Seu perfil não tem acesso ao cadastro de professores.</div>}
    >
      <Suspense fallback={<div className="hub-app-background grid min-h-screen place-items-center"><Loader2 className="size-8 animate-spin text-sky-600" /></div>}>
        <TeacherDisplayNamesWorkspace />
      </Suspense>
    </RoleGate>
  );
}
