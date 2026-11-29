"use client";

import Link from "next/link";
import { keccak256, toBytes } from "viem";
import {
  useAccount,
  useConnect,
  useDisconnect,
  useReadContract,
  useSwitchChain,
} from "wagmi";
import { injected } from "wagmi/connectors";
import { contrato, chainIdContrato } from "@/lib/contrato";

// O mesmo calculo que o contrato faz: keccak256("BANCO_ROLE")
const BANCO_ROLE = keccak256(toBytes("BANCO_ROLE"));

// Mesma ordem do enum no contrato: { Nenhum, Marisqueira, Comerciante }
const MARISQUEIRA = 1;
const COMERCIANTE = 2;

export default function Inicio() {
  const { address, isConnected, chainId } = useAccount();
  const { connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();

  // Leitura 1: esta conta tem o papel de banco?
  const { data: ehBanco } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "hasRole",
    args: [BANCO_ROLE, address],
    query: { enabled: !!address },
  });

  // Leitura 2: que tipo de membro esta conta e? (0, 1 ou 2)
  const { data: tipo } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "tipoMembro",
    args: [address],
    query: { enabled: !!address },
  });

  // Leitura 3: esta conta esta suspensa?
  const { data: suspenso } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "suspenso",
    args: [address],
    query: { enabled: !!address },
  });

  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-6 p-8 text-center">
      <h1 className="text-3xl font-bold">Sururote Digital</h1>
      <p>A moeda social do Vergel do Lago, na blockchain.</p>

      {!isConnected ? (
        <button
          className="rounded-xl bg-green-700 px-6 py-3 text-lg font-semibold text-white disabled:opacity-50"
          disabled={isPending}
          onClick={() => connect({ connector: injected() })}
        >
          {isPending ? "Abrindo a MetaMask..." : "Conectar carteira"}
        </button>
      ) : chainId !== chainIdContrato ? (
        <>
          <p>A MetaMask está em outra rede.</p>
          <button
            className="rounded-xl bg-green-700 px-6 py-3 text-white"
            onClick={() => switchChain({ chainId: chainIdContrato })}
          >
            Trocar para a rede do contrato
          </button>
        </>
      ) : (
        <>
          <p className="break-all text-sm opacity-70">Conectada: {address}</p>
          <Papel ehBanco={ehBanco as boolean | undefined} tipo={tipo} suspenso={suspenso as boolean | undefined} />
          <button className="text-sm underline" onClick={() => disconnect()}>
            Desconectar
          </button>
        </>
      )}

      <Link href="/transparencia" className="underline">
        Ver a página de transparência
      </Link>
    </main>
  );
}

function Papel({
  ehBanco,
  tipo,
  suspenso,
}: {
  ehBanco: boolean | undefined;
  tipo: unknown;
  suspenso: boolean | undefined;
}) {
  // Ainda esperando o contrato responder
  if (ehBanco === undefined || tipo === undefined) return <p>Carregando...</p>;

  if (ehBanco) return <Cartao titulo="Banco comunitário" href="/banco" />;
  if (suspenso) return <p>Sua conta está suspensa. Procure o banco comunitário.</p>;
  if (Number(tipo) === MARISQUEIRA) return <Cartao titulo="Marisqueira" href="/marisqueira" />;
  if (Number(tipo) === COMERCIANTE) return <Cartao titulo="Comerciante" href="/comerciante" />;

  return <p>Você não faz parte da comunidade.</p>;
}

function Cartao({ titulo, href }: { titulo: string; href: string }) {
  return (
    <div className="w-full rounded-xl border p-4">
      <p className="text-sm opacity-70">Você entrou como</p>
      <p className="text-2xl font-bold">{titulo}</p>
      <Link
        href={href}
        className="mt-3 inline-block rounded-xl bg-green-700 px-6 py-3 font-semibold text-white"
      >
        Abrir meu painel
      </Link>
    </div>
  );
}