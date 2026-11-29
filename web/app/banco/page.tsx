"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { isAddress, keccak256, parseAbiItem, toBytes } from "viem";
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

const BANCO_ROLE = keccak256(toBytes("BANCO_ROLE"));
const MARISQUEIRA = 1;
const COMERCIANTE = 2;
const ZERO = BigInt(0);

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

function curto(endereco: string) {
  return `${endereco.slice(0, 6)}…${endereco.slice(-4)}`;
}

type Membro = {
  conta: `0x${string}`;
  tipo: number;
  suspenso: boolean;
  kgNoMes: bigint;
  saldo: bigint;
};

export default function PainelBanco() {
  const { address, isConnected, chainId } = useAccount();
  const { connect } = useConnect();
  const { switchChain } = useSwitchChain();
  const cliente = usePublicClient({ chainId: chainIdContrato });

  // ---------- Leituras ----------
  const { data: ehBanco } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "hasRole",
    args: [BANCO_ROLE, address],
    query: { enabled: !!address },
  });
  const { data: preco, refetch: atualizarPreco } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "precoPorKg",
  });
  const { data: limite, refetch: atualizarLimite } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "limiteMensalKg",
  });
  const { data: taxa, refetch: atualizarTaxa } = useReadContract({
    ...contrato,
    chainId: chainIdContrato,
    functionName: "taxaResgateBps",
  });

  // ---------- Escrita (uma transacao por vez) ----------
  const { writeContract, data: hash, isPending, reset } = useWriteContract();
  const { isLoading: confirmando, isSuccess: confirmado } = useWaitForTransactionReceipt({
    hash,
    chainId: chainIdContrato,
  });
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const ocupado = isPending || confirmando;

  // Simula antes de enviar: se o contrato for recusar, mostra o motivo
  // ("limite mensal excedido", "marisqueira invalida"...) sem abrir a MetaMask.
  async function enviar(functionName: string, args: unknown[], mensagemOk: string) {
    if (!cliente || !address) return;
    setErro("");
    setAviso("");
    reset();
    try {
      await cliente.simulateContract({ ...contrato, functionName, args, account: address });
    } catch (e) {
      setErro(mensagemErro(e));
      return;
    }
    writeContract(
      { ...contrato, chainId: chainIdContrato, functionName, args },
      {
        onSuccess: () => setAviso(mensagemOk),
        onError: (e) => setErro(mensagemErro(e)),
      }
    );
  }

  // ---------- Lista de membros (vem dos eventos MembroCadastrado) ----------
  const [membros, setMembros] = useState<Membro[]>([]);
  useEffect(() => {
    const c = cliente;
    if (!c) return;
    async function carregar() {
      if (!c) return;
      const logs = await c.getLogs({
        address: contrato.address,
        event: eventoCadastro,
        fromBlock: ZERO,
      });
      const contas = [...new Set(logs.map((l) => l.args.conta as `0x${string}`))];
      const mes = (await c.readContract({ ...contrato, functionName: "mesAtual" })) as bigint;
      const lista = await Promise.all(
        contas.map(async (conta) => {
          const [tipo, suspenso, kg, saldo] = await Promise.all([
            c.readContract({ ...contrato, functionName: "tipoMembro", args: [conta] }),
            c.readContract({ ...contrato, functionName: "suspenso", args: [conta] }),
            c.readContract({ ...contrato, functionName: "kgNoMes", args: [conta, mes] }),
            c.readContract({ ...contrato, functionName: "balanceOf", args: [conta] }),
          ]);
          return {
            conta,
            tipo: Number(tipo),
            suspenso: suspenso as boolean,
            kgNoMes: kg as bigint,
            saldo: saldo as bigint,
          };
        })
      );
      setMembros(lista);
    }
    carregar();
  }, [cliente, confirmado]);

  // Depois de cada transacao confirmada, atualiza os parametros tambem
  useEffect(() => {
    if (confirmado) {
      atualizarPreco();
      atualizarLimite();
      atualizarTaxa();
    }
  }, [confirmado, atualizarPreco, atualizarLimite, atualizarTaxa]);

  // ---------- Campos dos formularios ----------
  const [novoEndereco, setNovoEndereco] = useState("");
  const [novoTipo, setNovoTipo] = useState(MARISQUEIRA);
  const [marisqueiraEscolhida, setMarisqueiraEscolhida] = useState("");
  const [kgTexto, setKgTexto] = useState("");
  const [precoTexto, setPrecoTexto] = useState("");
  const [limiteTexto, setLimiteTexto] = useState("");
  const [taxaTexto, setTaxaTexto] = useState("");

  // ---------- Telas de bloqueio ----------
  if (!isConnected) {
    return (
      <main className="p-8">
        <Link href="/" className="text-sm underline">← Início</Link>
        <h1 className="mt-4 text-2xl font-bold">Painel do banco</h1>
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
  if (ehBanco === undefined) return <Aviso texto="Carregando..." />;
  if (!ehBanco) {
    return <Aviso texto="Esta página é só para o banco comunitário. Troque para a conta Banco na MetaMask." />;
  }

  // ---------- Contas da previa da entrega ----------
  const marisqueiras = membros.filter((m) => m.tipo === MARISQUEIRA);
  const escolhida = marisqueiras.find((m) => m.conta === marisqueiraEscolhida);
  const kg = /^\d+$/.test(kgTexto) ? BigInt(kgTexto) : null;
  const precoAtual = preco as bigint | undefined;
  const limiteAtual = limite as bigint | undefined;
  const resta =
    escolhida && limiteAtual !== undefined ? limiteAtual - escolhida.kgNoMes : undefined;
  const passaDoLimite = kg !== null && resta !== undefined && kg > resta;

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <Link href="/" className="text-sm underline">← Início</Link>
      <h1 className="text-2xl font-bold">Painel do banco</h1>

      {/* Mensagens da ultima transacao */}
      {isPending && <p className="rounded bg-yellow-100 p-3 text-black">Confirme na MetaMask...</p>}
      {confirmando && <p className="rounded bg-yellow-100 p-3 text-black">Aguardando o bloco...</p>}
      {confirmado && aviso && <p className="rounded bg-green-100 p-3 text-black">{aviso}</p>}
      {erro && <p className="rounded bg-red-100 p-3 text-red-800">{erro}</p>}

      {/* ===== Registrar entrega ===== */}
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Registrar entrega de casca</h2>
        <select
          className="w-full rounded border bg-transparent p-2"
          value={marisqueiraEscolhida}
          onChange={(e) => setMarisqueiraEscolhida(e.target.value)}
        >
          <option value="">Escolha a marisqueira</option>
          {marisqueiras.map((m) => (
            <option key={m.conta} value={m.conta} disabled={m.suspenso}>
              {curto(m.conta)} {m.suspenso ? "(suspensa)" : ""}
            </option>
          ))}
        </select>
        <input
          className="w-full rounded border bg-transparent p-2"
          placeholder="Quantos kg? Ex.: 20"
          inputMode="numeric"
          value={kgTexto}
          onChange={(e) => setKgTexto(e.target.value)}
        />
        {escolhida && (
          <p className="text-sm">
            Já entregou este mês: {escolhida.kgNoMes.toString()} kg · Ainda cabe:{" "}
            <strong>{resta?.toString()} kg</strong>
          </p>
        )}
        {kg !== null && precoAtual !== undefined && (
          <p className="text-sm">
            Ela vai receber: <strong>{formatar(kg * precoAtual)} SURU</strong>
          </p>
        )}
        {passaDoLimite && <p className="text-sm text-red-600">Passa do limite do mês.</p>}
        <button
          className="rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50"
          disabled={!escolhida || kg === null || ocupado}
          onClick={() =>
            enviar(
              "registrarEntrega",
              [marisqueiraEscolhida, kg],
              `Entrega de ${kgTexto} kg registrada!`
            )
          }
        >
          Registrar entrega
        </button>
      </section>

      {/* ===== Cadastrar membro ===== */}
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Cadastrar membro</h2>
        <input
          className="w-full rounded border bg-transparent p-2"
          placeholder="Endereço da carteira (0x...)"
          value={novoEndereco}
          onChange={(e) => setNovoEndereco(e.target.value.trim())}
        />
        <select
          className="w-full rounded border bg-transparent p-2"
          value={novoTipo}
          onChange={(e) => setNovoTipo(Number(e.target.value))}
        >
          <option value={MARISQUEIRA}>Marisqueira</option>
          <option value={COMERCIANTE}>Comerciante</option>
        </select>
        {novoEndereco && !isAddress(novoEndereco) && (
          <p className="text-sm text-red-600">Endereço inválido.</p>
        )}
        <button
          className="rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50"
          disabled={!isAddress(novoEndereco) || ocupado}
          onClick={() =>
            enviar("cadastrarMembro", [novoEndereco, novoTipo], "Membro cadastrado!")
          }
        >
          Cadastrar
        </button>
      </section>

      {/* ===== Lista de membros ===== */}
      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Membros</h2>
        {membros.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum membro cadastrado ainda.</p>
        ) : (
          <ul className="space-y-2">
            {membros.map((m) => (
              <li key={m.conta} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {curto(m.conta)} · {m.tipo === MARISQUEIRA ? "Marisqueira" : "Comerciante"}
                  {m.tipo === MARISQUEIRA && ` · ${m.kgNoMes.toString()} kg no mês`}
                  {" · "}
                  {formatar(m.saldo)} SURU
                  {m.suspenso && <strong className="text-red-600"> · suspenso</strong>}
                </span>
                <button
                  className="rounded border px-2 py-1 disabled:opacity-50"
                  disabled={ocupado}
                  onClick={() =>
                    enviar(
                      "definirSuspensao",
                      [m.conta, !m.suspenso],
                      m.suspenso ? "Membro reativado!" : "Membro suspenso!"
                    )
                  }
                >
                  {m.suspenso ? "Reativar" : "Suspender"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ===== Parametros ===== */}
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Parâmetros</h2>
        <p className="text-sm">
          Preço por kg: <strong>{formatar(precoAtual)} SURU</strong> · Limite:{" "}
          <strong>{limiteAtual?.toString() ?? "..."} kg/mês</strong> · Taxa de resgate:{" "}
          <strong>{taxa === undefined ? "..." : Number(taxa) / 100}%</strong>
        </p>
        <div className="grid grid-cols-3 gap-2">
          <input
            className="rounded border bg-transparent p-2"
            placeholder="Preço/kg (2,00)"
            inputMode="decimal"
            value={precoTexto}
            onChange={(e) => setPrecoTexto(e.target.value)}
          />
          <input
            className="rounded border bg-transparent p-2"
            placeholder="Limite (150)"
            inputMode="numeric"
            value={limiteTexto}
            onChange={(e) => setLimiteTexto(e.target.value)}
          />
          <input
            className="rounded border bg-transparent p-2"
            placeholder="Taxa % (1)"
            inputMode="decimal"
            value={taxaTexto}
            onChange={(e) => setTaxaTexto(e.target.value)}
          />
        </div>
        <button
          className="rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50"
          disabled={!precoTexto || !/^\d+$/.test(limiteTexto) || !taxaTexto || ocupado}
          onClick={() => {
            // "2,00" -> 200 unidades · "1" % -> 100 bps
            const novoPreco = BigInt(Math.round(Number(precoTexto.replace(",", ".")) * 100));
            const novaTaxa = BigInt(Math.round(Number(taxaTexto.replace(",", ".")) * 100));
            enviar(
              "definirParametros",
              [novoPreco, BigInt(limiteTexto), novaTaxa],
              "Parâmetros atualizados!"
            );
          }}
        >
          Salvar parâmetros
        </button>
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
  // "...reverted with the following reason: limite mensal excedido" -> "limite mensal excedido"
  const motivo = texto.split("reason:")[1];
  return motivo ? `O contrato recusou: ${motivo.trim()}` : texto;
}
