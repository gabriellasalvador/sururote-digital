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
import { contrato, chainIdContrato, blocoInicial } from "@/lib/contrato";

const COMERCIANTE = 2;
const ZERO = BigInt(0);
const DEZ_MIL = BigInt(10000);

const eventoTransfer = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);
const eventoResgate = parseAbiItem(
  "event Resgatado(uint256 indexed id, address indexed comerciante, uint256 valor, uint256 liquido, uint256 taxa)"
);
const eventoPagamento = parseAbiItem(
  "event PagamentoRegistrado(uint256 indexed id, bytes32 hashComprovante)"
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

function curto(texto: string) {
  return `${texto.slice(0, 6)}…${texto.slice(-4)}`;
}

type Pagamento = { de: string; valor: bigint };
type Resgate = { id: bigint; valor: bigint; liquido: bigint; hashPix: string | null };
type Pedido = { valor: bigint; liquido: bigint; taxa: bigint };

export default function PainelComerciante() {
  const { address, isConnected, chainId } = useAccount();
  const { connect } = useConnect();
  const { switchChain } = useSwitchChain();
  const cliente = usePublicClient({ chainId: chainIdContrato });
  const [valorTexto, setValorTexto] = useState("");
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([]);
  const [resgates, setResgates] = useState<Resgate[]>([]);
  // Guarda o resgate que foi enviado, para mostrar na mensagem de sucesso
  const [pedido, setPedido] = useState<Pedido | null>(null);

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

  // Historico: pagamentos recebidos, resgates feitos e se o banco ja pagou o PIX
  useEffect(() => {
    const c = cliente;
    if (!c || !address) return;
    async function carregar() {
      if (!c || !address) return;
      const [logsTransfer, logsResgate, logsPagamento] = await Promise.all([
        c.getLogs({ address: contrato.address, event: eventoTransfer, args: { to: address }, fromBlock: blocoInicial }),
        c.getLogs({ address: contrato.address, event: eventoResgate, args: { comerciante: address }, fromBlock: blocoInicial }),
        c.getLogs({ address: contrato.address, event: eventoPagamento, fromBlock: blocoInicial }),
      ]);

      // id do resgate -> hash do comprovante do PIX
      const pagos = new Map<string, string>();
      for (const l of logsPagamento) {
        if (l.args.id !== undefined && l.args.hashComprovante) {
          pagos.set(l.args.id.toString(), l.args.hashComprovante);
        }
      }

      setPagamentos(
        logsTransfer.map((l) => ({ de: l.args.from ?? "", valor: l.args.value ?? ZERO })).reverse()
      );
      setResgates(
        logsResgate
          .map((l) => {
            const id = l.args.id ?? ZERO;
            return {
              id,
              valor: l.args.valor ?? ZERO,
              liquido: l.args.liquido ?? ZERO,
              hashPix: pagos.get(id.toString()) ?? null,
            };
          })
          .reverse()
      );
    }
    carregar();
    const intervalo = setInterval(carregar, 5000);
    return () => clearInterval(intervalo);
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
  const aReceber = resgates.filter((r) => r.hashPix === null).reduce((soma, r) => soma + r.liquido, ZERO);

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

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-lg border p-4">
          <p className="text-sm opacity-70">Seu saldo</p>
          <p className="text-3xl font-bold">{formatar(saldoAtual)} SURU</p>
        </section>
        <section className="rounded-lg border p-4">
          <p className="text-sm opacity-70">PIX a receber do banco</p>
          <p className="text-3xl font-bold">R$ {formatar(aReceber)}</p>
        </section>
      </div>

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
            Resgate de <strong>{formatar(pedido.valor)} SURU</strong> registrado! Agora é só aguardar o
            banco pagar <strong>R$ {formatar(pedido.liquido)}</strong> via PIX (taxa de {formatar(pedido.taxa)} SURU).
          </p>
        )}
        {error && <p className="text-sm text-red-600">{mensagemErro(error)}</p>}
      </section>

      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Meus resgates</h2>
        {resgates.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum resgate ainda.</p>
        ) : (
          <ul className="space-y-2">
            {resgates.map((r) => (
              <li key={r.id.toString()} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  #{r.id.toString()} · {formatar(r.valor)} SURU → R$ {formatar(r.liquido)}
                </span>
                {r.hashPix ? (
                  <span className="text-green-600" title={r.hashPix}>
                    PIX recebido ✔ (comprovante {curto(r.hashPix)})
                  </span>
                ) : (
                  <span className="text-amber-500">aguardando PIX do banco</span>
                )}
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