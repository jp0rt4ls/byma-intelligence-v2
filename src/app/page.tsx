import { Terminal } from "@/features/terminal/components/Terminal";
import { redirect } from "next/navigation";
import { loadTerminal } from "@/features/terminal/data";
import { hrefFor } from "@/features/terminal/params";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const model = await loadTerminal(await searchParams);
  // Enter en el buscador abrió una ficha (TAREA-11): se redirige a la URL efectiva, sin `buscar` ni `ir`, y el
  // foco va al título del gráfico. La URL nueva no lleva `ir`, así que no hay bucle.
  if (model.search?.kind === "opened") redirect(`${hrefFor(model.params)}#grafico-titulo`);
  return <Terminal model={model} />;
}
