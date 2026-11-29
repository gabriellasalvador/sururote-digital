"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { parseAbiItem } from "viem";
import { usePublicClient, useReadContract } from "wagmi";
import { contrato, chainIdContrato } from "@/lib/contrato";

const ZERO = BigInt(0);

const eventoEntrega = parseAbiItem(
  "event EntregaRegistrada(address indexed marisqueira, uint256 kg, uint256 valor, uint256 mes)"
);
const eventoResgate = parseAbiItem(
  "event Resgatado(address indexed comerciante, uint256 valor, uint256 liquido, uint256 taxa)"
);

function formatar(unidades: bigint | undefined) {
  if (unidades === undefined) return "...";
  return (Number(unidades) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function curto(endereco: string) {
  return `${endereco.slice(0, 6)}…${endereco.slice(-4)}`;
}

// Le um total do contrato e atualiza a cada 5 segundos
function useTotal(functionName: string) {
  const { data } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName,
    query: { refetchInterval: 5000 },
  });
  return data as bigint | undefined;
}

type Entrega = { marisqueira: string; kg: bigint; valor: bigint };
type Resgate = { comerciante: string; valor: bigint; liquido: bigint };

export default function Transparencia() {
  const cliente = usePublicClient({ chainId: chainIdContrato });
  const totalKg = useTotal("totalKg");
  const emitido = useTotal("totalEmitido");
  const resgatado = useTotal("totalResgatado");
  const taxas = useTotal("totalTaxas");
  const circulacao = useTotal("totalSupply");
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [resgates, setResgates] = useState<Resgate[]>([]);

  // Historico publico de entregas e resgates (eventos do contrato)
  useEffect(() => {
    const c = cliente;
    if (!c) return;
    async function carregar() {
      if (!c) return;
      const [logsEntrega, logsResgate] = await Promise.all([
        c.getLogs({ address: contrato.address, event: eventoEntrega, fromBlock: ZERO }),
        c.getLogs({ address: contrato.address, event: eventoResgate, fromBlock: ZERO }),
      ]);
      setEntregas(
        logsEntrega
          .map((l) => ({
            marisqueira: l.args.marisqueira ?? "",
            kg: l.args.kg ?? ZERO,
            valor: l.args.valor ?? ZERO,
          }))
          .reverse()
      );
      setResgates(
        logsResgate
          .map((l) => ({
            comerciante: l.args.comerciante ?? "",
            valor: l.args.valor ?? ZERO,
            liquido: l.args.liquido ?? ZERO,
          }))
          .reverse()
      );
    }
    carregar();
    const intervalo = setInterval(carregar, 5000);
    return () => clearInterval(intervalo);
  }, [cliente]);

  const confere =
    emitido !== undefined && resgatado !== undefined && circulacao !== undefined
      ? emitido - resgatado === circulacao
      : undefined;

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <Link href="/" className="text-sm underline">← Início</Link>
      <h1 className="text-2xl font-bold">Transparência da Sururote Digital</h1>
      <p className="opacity-70">
        Qualquer pessoa pode conferir estes números: eles vêm direto do contrato na blockchain.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Cartao titulo="Casca de sururu recolhida" valor={`${totalKg?.toString() ?? "..."} kg`} />
        <Cartao titulo="Renda gerada às marisqueiras" valor={`${formatar(emitido)} SURU`} detalhe="Total emitido pelas entregas" />
        <Cartao titulo="Em circulação no bairro" valor={`${formatar(circulacao)} SURU`} detalhe={`O banco precisa ter R$ ${formatar(circulacao)} em caixa`} />
        <Cartao titulo="Resgatado pelos comerciantes" valor={`${formatar(resgatado)} SURU`} detalhe={`Taxas retidas: ${formatar(taxas)} SURU`} />
      </div>

      {confere !== undefined && (
        <p className={confere ? "text-green-600" : "text-red-600"}>
          Emitido − resgatado = em circulação: {confere ? "✔ confere" : "✘ não confere"}
        </p>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Últimas entregas de casca</h2>
        {entregas.length === 0 ? (
          <p className="text-sm opacity-70">Nenhuma entrega ainda.</p>
        ) : (
          <ul className="space-y-1">
            {entregas.slice(0, 10).map((e, i) => (
              <li key={i} className="flex justify-between text-sm">
                <span>Marisqueira {curto(e.marisqueira)} · {e.kg.toString()} kg</span>
                <span>+{formatar(e.valor)} SURU</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Últimos resgates</h2>
        {resgates.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum resgate ainda.</p>
        ) : (
          <ul className="space-y-1">
            {resgates.slice(0, 10).map((r, i) => (
              <li key={i} className="flex justify-between text-sm">
                <span>Comerciante {curto(r.comerciante)}</span>
                <span>{formatar(r.valor)} SURU → R$ {formatar(r.liquido)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function Cartao({ titulo, valor, detalhe }: { titulo: string; valor: string; detalhe?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-sm opacity-70">{titulo}</p>
      <p className="text-2xl font-bold">{valor}</p>
      {detalhe && <p className="text-xs opacity-70">{detalhe}</p>}
    </div>
  );
}