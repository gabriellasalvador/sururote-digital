"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { parseAbiItem } from "viem";
import {
  useAccount,
  useConnect,
  usePublicClient,
  useReadContract,
  useSwitchChain,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";
import { injected } from "wagmi/connectors";
import { contrato, chainIdContrato } from "@/lib/contrato";

const COMERCIANTE = 2;
const ZERO = BigInt(0);
const DEZ_MIL = BigInt(10000);

const eventoTransfer = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);
const eventoResgate = parseAbiItem(
  "event Resgatado(address indexed comerciante, uint256 valor, uint256 liquido, uint256 taxa)"
);

// 1050 -> "10,50"
function formatar(unidades: bigint | undefined) {
  if (unidades === undefined) return "...";
  return (Number(unidades) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// "10,50" -> 1050
function paraUnidades(texto: string) {
  const numero = Number(texto.replace(",", "."));
  if (!Number.isFinite(numero) || numero <= 0) return null;
  return BigInt(Math.round(numero * 100));
}

function curto(endereco: string) {
  return `${endereco.slice(0, 6)}…${endereco.slice(-4)}`;
}

type Pagamento = { de: string; valor: bigint };
type Resgate = { valor: bigint; liquido: bigint; taxa: bigint };

export default function PainelComerciante() {
  const { address, isConnected, chainId } = useAccount();
  const { connect } = useConnect();
  const { switchChain } = useSwitchChain();
  const cliente = usePublicClient({ chainId: chainIdContrato });
  const [valorTexto, setValorTexto] = useState("");
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([]);
  const [resgates, setResgates] = useState<Resgate[]>([]);
  // Guarda o resgate que foi enviado, para mostrar na mensagem de sucesso
  const [pedido, setPedido] = useState<Resgate | null>(null);

  const { data: tipo } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "tipoMembro",
    args: [address],
    query: { enabled: !!address },
  });
  const { data: saldo, refetch: atualizarSaldo } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "balanceOf",
    args: [address],
    query: { enabled: !!address },
  });
  const { data: taxaBps } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "taxaResgateBps",
  });

  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading: confirmando, isSuccess: confirmado } = useWaitForTransactionReceipt({
    hash,
    chainId: chainIdContrato,
  });

  // Historico: pagamentos recebidos (Transfer) e resgates feitos (Resgatado)
  useEffect(() => {
    const c = cliente;
    if (!c || !address) return;
    c.getLogs({ address: contrato.address, event: eventoTransfer, args: { to: address }, fromBlock: ZERO })
      .then((logs) =>
        setPagamentos(
          logs.map((l) => ({ de: l.args.from ?? "", valor: l.args.value ?? ZERO })).reverse()
        )
      );
    c.getLogs({ address: contrato.address, event: eventoResgate, args: { comerciante: address }, fromBlock: ZERO })
      .then((logs) =>
        setResgates(
          logs
            .map((l) => ({
              valor: l.args.valor ?? ZERO,
              liquido: l.args.liquido ?? ZERO,
              taxa: l.args.taxa ?? ZERO,
            }))
            .reverse()
        )
      );
  }, [cliente, address, confirmado]);

  // Depois de um resgate confirmado, atualiza o saldo e limpa o campo
  useEffect(() => {
    if (confirmado) {
      atualizarSaldo();
      setValorTexto("");
    }
  }, [confirmado, atualizarSaldo]);

  if (!isConnected) {
    return (
      <main className="p-8">
        <Link href="/" className="text-sm underline">← Início</Link>
        <h1 className="mt-4 text-2xl font-bold">Painel do comerciante</h1>
        <button
          className="mt-4 rounded bg-blue-600 px-4 py-2 text-white"
          onClick={() => connect({ connector: injected() })}
        >
          Conectar carteira
        </button>
      </main>
    );
  }
  if (chainId !== chainIdContrato) {
    return (
      <main className="p-8">
        <p>A MetaMask está em outra rede.</p>
        <button
          className="mt-4 rounded bg-blue-600 px-4 py-2 text-white"
          onClick={() => switchChain({ chainId: chainIdContrato })}
        >
          Trocar para a rede do contrato
        </button>
      </main>
    );
  }
  if (tipo === undefined) return <Aviso texto="Carregando..." />;
  if (Number(tipo) !== COMERCIANTE) {
    return <Aviso texto="Esta página é só para comerciantes. Troque para a conta Comerciante na MetaMask." />;
  }

  const saldoAtual = saldo as bigint | undefined;
  const unidades = paraUnidades(valorTexto);
  const bps = (taxaBps as bigint | undefined) ?? ZERO;
  const taxa = unidades === null ? ZERO : (unidades * bps) / DEZ_MIL;
  const liquido = unidades === null ? ZERO : unidades - taxa;
  const semSaldo = unidades !== null && saldoAtual !== undefined && unidades > saldoAtual;

  function resgatar() {
    if (unidades === null) return;
    setPedido({ valor: unidades, liquido, taxa });
    writeContract({
      ...contrato,
      chainId: chainIdContrato,
      functionName: "resgatar",
      args: [unidades],
    });
  }

  return (
    <main className="mx-auto max-w-xl space-y-6 p-8">
      <Link href="/" className="text-sm underline">← Início</Link>
      <h1 className="text-2xl font-bold">Painel do comerciante</h1>

      <section className="rounded-lg border p-4">
        <p className="text-sm opacity-70">Seu saldo</p>
        <p className="text-3xl font-bold">{formatar(saldoAtual)} SURU</p>
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Trocar Sururotes por reais</h2>
        <input
          className="w-full rounded border bg-transparent p-2"
          placeholder="Quanto quer resgatar? Ex.: 10,00"
          inputMode="decimal"
          value={valorTexto}
          onChange={(e) => setValorTexto(e.target.value)}
        />
        {unidades !== null && (
          <p className="text-sm">
            Taxa do banco: {formatar(taxa)} SURU · Você recebe: <strong>R$ {formatar(liquido)}</strong>
          </p>
        )}
        {semSaldo && <p className="text-sm text-red-600">Saldo insuficiente.</p>}
        <button
          className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
          disabled={unidades === null || semSaldo || isPending || confirmando}
          onClick={resgatar}
        >
          {isPending ? "Confirme na MetaMask..." : confirmando ? "Aguardando o bloco..." : "Resgatar"}
        </button>
        {confirmado && pedido && (
          <p className="rounded bg-green-600/15 p-3 text-sm text-green-600">
            Resgate de <strong>{formatar(pedido.valor)} SURU</strong> registrado!
            O banco paga <strong>R$ {formatar(pedido.liquido)}</strong> via PIX
            (taxa de {formatar(pedido.taxa)} SURU).
          </p>
        )}
        {error && <p className="text-sm text-red-600">{mensagemErro(error)}</p>}
      </section>

      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Meus resgates</h2>
        {resgates.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum resgate ainda.</p>
        ) : (
          <ul className="space-y-1">
            {resgates.map((r, i) => (
              <li key={i} className="flex justify-between text-sm">
                <span>{formatar(r.valor)} SURU resgatados</span>
                <span>→ R$ {formatar(r.liquido)} via PIX</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Pagamentos recebidos</h2>
        {pagamentos.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum pagamento ainda.</p>
        ) : (
          <ul className="space-y-1">
            {pagamentos.map((p, i) => (
              <li key={i} className="flex justify-between text-sm">
                <span>De {curto(p.de)}</span>
                <span>+{formatar(p.valor)} SURU</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function Aviso({ texto }: { texto: string }) {
  return (
    <main className="p-8">
      <Link href="/" className="text-sm underline">← Início</Link>
      <p className="mt-4">{texto}</p>
    </main>
  );
}

function mensagemErro(erro: Error) {
  return (erro as Error & { shortMessage?: string }).shortMessage ?? erro.message;
}