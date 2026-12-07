"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { isAddress, parseAbiItem } from "viem";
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

const MARISQUEIRA = 1;
const COMERCIANTE = 2;
const ZERO = BigInt(0);
const OUTRO = "outro";
const GATEWAY_IPFS = "https://ipfs.io/ipfs/";

const eventoEntrega = parseAbiItem(
  "event EntregaRegistrada(address indexed marisqueira, uint256 kg, uint256 valor, uint256 mes, string comprovante)"
);
const eventoTransfer = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);
const eventoCadastro = parseAbiItem(
  "event MembroCadastrado(address indexed conta, uint8 tipo)"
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

// CIDs de verdade comecam com "baf" (versao 1) ou "Qm" (versao 0)
function ehCid(texto: string) {
  return texto.startsWith("baf") || texto.startsWith("Qm");
}

type Entrega = { kg: bigint; valor: bigint; comprovante: string };
type Movimento = { tipo: "entrada" | "saida"; outro: string; valor: bigint };

export default function PainelMarisqueira() {
  const { address, isConnected, chainId } = useAccount();
  const { connect } = useConnect();
  const { switchChain } = useSwitchChain();
  const cliente = usePublicClient({ chainId: chainIdContrato });

  // ---------- Leituras ----------
  const { data: tipo } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "tipoMembro",
    args: [address],
    query: { enabled: !!address },
  });
  const { data: suspensa } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "suspenso",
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
  const { data: limite } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "limiteMensalKg",
  });
  const { data: mes } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "mesAtual",
  });
  const { data: kgNoMes } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "kgNoMes",
    args: [address, mes],
    query: { enabled: !!address && mes !== undefined },
  });

  // ---------- Escrita: pagar ----------
  const { writeContract, data: hash, isPending, reset } = useWriteContract();
  const { isLoading: confirmando, isSuccess: confirmado } = useWaitForTransactionReceipt({
    hash,
    chainId: chainIdContrato,
  });
  const [erro, setErro] = useState("");
  const ocupado = isPending || confirmando;

  // ---------- Historicos (vem dos eventos do contrato) ----------
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [extrato, setExtrato] = useState<Movimento[]>([]);
  const [comerciantes, setComerciantes] = useState<`0x${string}`[]>([]);

  useEffect(() => {
    const c = cliente;
    if (!c || !address) return;
    async function carregar() {
      if (!c || !address) return;
      const base = { address: contrato.address, fromBlock: blocoInicial } as const;
      const [logsEntrega, logsEntrada, logsSaida, logsCadastro] = await Promise.all([
        c.getLogs({ ...base, event: eventoEntrega, args: { marisqueira: address } }),
        c.getLogs({ ...base, event: eventoTransfer, args: { to: address } }),
        c.getLogs({ ...base, event: eventoTransfer, args: { from: address } }),
        c.getLogs({ ...base, event: eventoCadastro }),
      ]);

      setEntregas(
        logsEntrega
          .map((l) => ({
            kg: l.args.kg ?? ZERO,
            valor: l.args.valor ?? ZERO,
            comprovante: l.args.comprovante ?? "",
          }))
          .reverse()
      );

      // Extrato: junta entradas e saidas na ordem em que aconteceram
      const movimentos = [
        ...logsEntrada.map((l) => ({
          ordem: Number(l.blockNumber) * 1000 + l.logIndex,
          tipo: "entrada" as const,
          outro: l.args.from ?? "",
          valor: l.args.value ?? ZERO,
        })),
        ...logsSaida.map((l) => ({
          ordem: Number(l.blockNumber) * 1000 + l.logIndex,
          tipo: "saida" as const,
          outro: l.args.to ?? "",
          valor: l.args.value ?? ZERO,
        })),
      ].sort((a, b) => b.ordem - a.ordem);
      setExtrato(movimentos);

      // Comerciantes = contas cadastradas cujo ultimo cadastro foi como Comerciante
      const ultimoTipo = new Map<`0x${string}`, number>();
      for (const l of logsCadastro) {
        if (l.args.conta) ultimoTipo.set(l.args.conta, Number(l.args.tipo));
      }
      setComerciantes([...ultimoTipo].filter(([, t]) => t === COMERCIANTE).map(([conta]) => conta));
    }
    carregar();
  }, [cliente, address, confirmado]);

  // Depois de um pagamento confirmado, atualiza o saldo
  const [valorTexto, setValorTexto] = useState("");
  const [destinoEscolhido, setDestinoEscolhido] = useState("");
  const [outroEndereco, setOutroEndereco] = useState("");
  useEffect(() => {
    if (confirmado) atualizarSaldo();
  }, [confirmado, atualizarSaldo]);

  // ---------- Telas de bloqueio ----------
  if (!isConnected) {
    return (
      <main className="p-8">
        <Link href="/" className="text-sm underline">← Início</Link>
        <h1 className="mt-4 text-2xl font-bold">Painel da marisqueira</h1>
        <button
          className="mt-4 rounded bg-green-700 px-4 py-2 text-white"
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
          className="mt-4 rounded bg-green-700 px-4 py-2 text-white"
          onClick={() => switchChain({ chainId: chainIdContrato })}
        >
          Trocar para a rede do contrato
        </button>
      </main>
    );
  }
  if (tipo === undefined) return <Aviso texto="Carregando..." />;
  if (Number(tipo) !== MARISQUEIRA) {
    return <Aviso texto="Esta página é só para marisqueiras. Troque para a conta Marisqueira na MetaMask." />;
  }

  // ---------- Contas da tela ----------
  const saldoAtual = saldo as bigint | undefined;
  const limiteAtual = limite as bigint | undefined;
  const kgMes = kgNoMes as bigint | undefined;
  const resta = limiteAtual !== undefined && kgMes !== undefined ? limiteAtual - kgMes : undefined;

  const destino = destinoEscolhido === OUTRO ? outroEndereco : destinoEscolhido;
  const unidades = paraUnidades(valorTexto);
  const semSaldo = unidades !== null && saldoAtual !== undefined && unidades > saldoAtual;
  const podePagar = isAddress(destino) && unidades !== null && !semSaldo && !ocupado;

  // Simula antes de enviar: se o contrato for recusar ("fora da comunidade"),
  // mostra o motivo sem abrir a MetaMask.
  async function pagar() {
    if (!cliente || !address || unidades === null) return;
    setErro("");
    reset();
    const pedido = { ...contrato, functionName: "transfer", args: [destino, unidades] };
    try {
      await cliente.simulateContract({ ...pedido, account: address });
    } catch (e) {
      setErro(mensagemErro(e));
      return;
    }
    writeContract(
      { ...pedido, chainId: chainIdContrato },
      {
        onSuccess: () => setValorTexto(""),
        onError: (e) => setErro(mensagemErro(e)),
      }
    );
  }

  return (
    <main className="mx-auto max-w-xl space-y-6 p-8">
      <Link href="/" className="text-sm underline">← Início</Link>
      <h1 className="text-2xl font-bold">Painel da marisqueira</h1>

      {suspensa === true && (
        <p className="rounded bg-red-100 p-3 text-red-800">
          Sua conta está suspensa: você não pode pagar nem receber. Procure o banco comunitário.
        </p>
      )}

      {/* ===== Saldo e limite ===== */}
      <section className="grid grid-cols-2 gap-4">
        <div className="rounded-lg border p-4">
          <p className="text-sm opacity-70">Seu saldo</p>
          <p className="text-3xl font-bold">{formatar(saldoAtual)}</p>
          <p className="text-sm">SURU</p>
        </div>
        <div className="rounded-lg border p-4">
          <p className="text-sm opacity-70">Ainda cabe este mês</p>
          <p className="text-3xl font-bold">{resta?.toString() ?? "..."}</p>
          <p className="text-sm">
            kg de {limiteAtual?.toString() ?? "..."} (já entregou {kgMes?.toString() ?? "..."})
          </p>
        </div>
      </section>

      {/* ===== Pagar ===== */}
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Pagar</h2>
        <select
          className="w-full rounded border bg-transparent p-2"
          value={destinoEscolhido}
          onChange={(e) => setDestinoEscolhido(e.target.value)}
        >
          <option value="">Para quem?</option>
          {comerciantes.map((c) => (
            <option key={c} value={c}>
              Comerciante {curto(c)}
            </option>
          ))}
          <option value={OUTRO}>Outro endereço...</option>
        </select>
        {destinoEscolhido === OUTRO && (
          <input
            className="w-full rounded border bg-transparent p-2"
            placeholder="Endereço da carteira (0x...)"
            value={outroEndereco}
            onChange={(e) => setOutroEndereco(e.target.value.trim())}
          />
        )}
        <input
          className="w-full rounded border bg-transparent p-2"
          placeholder="Quanto? Ex.: 12,50"
          inputMode="decimal"
          value={valorTexto}
          onChange={(e) => setValorTexto(e.target.value)}
        />
        {semSaldo && <p className="text-sm text-red-600">Saldo insuficiente.</p>}
        <button
          className="rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50"
          disabled={!podePagar}
          onClick={pagar}
        >
          {isPending ? "Confirme na MetaMask..." : confirmando ? "Aguardando o bloco..." : "Pagar"}
        </button>
        {confirmado && <p className="text-sm text-green-600">Pagamento enviado!</p>}
        {erro && <p className="text-sm text-red-600">{erro}</p>}
      </section>

      {/* ===== Entregas ===== */}
      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Minhas entregas de casca</h2>
        {entregas.length === 0 ? (
          <p className="text-sm opacity-70">Nenhuma entrega ainda.</p>
        ) : (
          <ul className="space-y-1">
            {entregas.map((e, i) => (
              <li key={i} className="flex items-center justify-between gap-2 text-sm">
                <span>{e.kg.toString()} kg</span>
                {ehCid(e.comprovante) ? (
                  <a
                    href={`${GATEWAY_IPFS}${e.comprovante}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    ver foto da pesagem
                  </a>
                ) : (
                  <span className="opacity-60">sem foto</span>
                )}
                <span>+{formatar(e.valor)} SURU</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ===== Extrato ===== */}
      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Extrato</h2>
        {extrato.length === 0 ? (
          <p className="text-sm opacity-70">Nenhuma movimentação ainda.</p>
        ) : (
          <ul className="space-y-1">
            {extrato.map((m, i) => (
              <li key={i} className="flex justify-between text-sm">
                <span>
                  {m.tipo === "saida"
                    ? `Pagou ${curto(m.outro)}`
                    : m.outro === "0x0000000000000000000000000000000000000000"
                      ? "Entrega de casca"
                      : `Recebeu de ${curto(m.outro)}`}
                </span>
                <span className={m.tipo === "saida" ? "text-red-600" : "text-green-600"}>
                  {m.tipo === "saida" ? "−" : "+"}
                  {formatar(m.valor)} SURU
                </span>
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

function mensagemErro(erro: unknown) {
  const e = erro as Error & { shortMessage?: string };
  const texto = e.shortMessage ?? e.message;
  // "...reverted with the following reason: fora da comunidade" -> "fora da comunidade"
  const motivo = texto.split("reason:")[1];
  return motivo ? `O contrato recusou: ${motivo.trim()}` : texto;
}