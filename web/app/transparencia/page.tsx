"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { parseAbiItem } from "viem";
import { usePublicClient, useReadContract } from "wagmi";
import { contrato, chainIdContrato, blocoInicial } from "@/lib/contrato";

const ZERO = BigInt(0);
const GATEWAY_IPFS = "https://ipfs.io/ipfs/";

const eventoEntrega = parseAbiItem(
  "event EntregaRegistrada(address indexed marisqueira, uint256 kg, uint256 valor, uint256 mes, string comprovante)"
);
const eventoResgate = parseAbiItem(
  "event Resgatado(uint256 indexed id, address indexed comerciante, uint256 valor, uint256 liquido, uint256 taxa)"
);
const eventoPagamento = parseAbiItem(
  "event PagamentoRegistrado(uint256 indexed id, bytes32 hashComprovante)"
);

function formatar(unidades: bigint | undefined) {
  if (unidades === undefined) return "...";
  return (Number(unidades) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function curto(texto: string) {
  return `${texto.slice(0, 6)}…${texto.slice(-4)}`;
}

// CIDs de verdade comecam com "baf" (versao 1) ou "Qm" (versao 0)
function ehCid(texto: string) {
  return texto.startsWith("baf") || texto.startsWith("Qm");
}

// SHA-256 de um arquivo, calculado no proprio navegador (o arquivo nao sai do computador)
async function sha256DoArquivo(arquivo: File) {
  const conteudo = await arquivo.arrayBuffer();
  const resumo = await crypto.subtle.digest("SHA-256", conteudo);
  const hex = Array.from(new Uint8Array(resumo))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `0x${hex}`;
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

type Entrega = { marisqueira: string; kg: bigint; valor: bigint; comprovante: string };
type Resgate = { id: bigint; comerciante: string; valor: bigint; liquido: bigint; hashPix: string | null };
type Verificacao = { nome: string; hash: string; resgate: Resgate | null };

const PASSOS = [
  { numero: "1", texto: "A marisqueira entrega casca de sururu ao banco comunitário" },
  { numero: "2", texto: "Recebe Sururotes pela casca (1 SURU = R$ 1,00)" },
  { numero: "3", texto: "Gasta os Sururotes no comércio do bairro" },
  { numero: "4", texto: "O comerciante troca por reais no banco, via PIX" },
];

export default function Transparencia() {
  const cliente = usePublicClient({ chainId: chainIdContrato });
  const totalKg = useTotal("totalKg");
  const emitido = useTotal("totalEmitido");
  const resgatado = useTotal("totalResgatado");
  const taxas = useTotal("totalTaxas");
  const circulacao = useTotal("totalSupply");
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [resgates, setResgates] = useState<Resgate[]>([]);
  const [verificacao, setVerificacao] = useState<Verificacao | null>(null);

  // Historico publico: entregas, resgates e pagamentos registrados pelo banco
  useEffect(() => {
    const c = cliente;
    if (!c) return;
    async function carregar() {
      if (!c) return;
      const [logsEntrega, logsResgate, logsPagamento] = await Promise.all([
        c.getLogs({ address: contrato.address, event: eventoEntrega, fromBlock: blocoInicial }),
        c.getLogs({ address: contrato.address, event: eventoResgate, fromBlock: blocoInicial }),
        c.getLogs({ address: contrato.address, event: eventoPagamento, fromBlock: blocoInicial }),
      ]);

      // id do resgate -> hash do comprovante do PIX
      const pagos = new Map<string, string>();
      for (const l of logsPagamento) {
        if (l.args.id !== undefined && l.args.hashComprovante) {
          pagos.set(l.args.id.toString(), l.args.hashComprovante);
        }
      }

      setEntregas(
        logsEntrega
          .map((l) => ({
            marisqueira: l.args.marisqueira ?? "",
            kg: l.args.kg ?? ZERO,
            valor: l.args.valor ?? ZERO,
            comprovante: l.args.comprovante ?? "",
          }))
          .reverse()
      );
      setResgates(
        logsResgate
          .map((l) => {
            const id = l.args.id ?? ZERO;
            return {
              id,
              comerciante: l.args.comerciante ?? "",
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
  }, [cliente]);

  // Calcula o hash do arquivo escolhido e procura um pagamento com o mesmo hash
  async function verificar(arquivo: File | undefined) {
    if (!arquivo) return;
    const hash = await sha256DoArquivo(arquivo);
    const resgate = resgates.find((r) => r.hashPix !== null && r.hashPix.toLowerCase() === hash) ?? null;
    setVerificacao({ nome: arquivo.name, hash, resgate });
  }

  const confere =
    emitido !== undefined && resgatado !== undefined && circulacao !== undefined
      ? emitido - resgatado === circulacao
      : undefined;
  const pendentes = resgates.filter((r) => r.hashPix === null);
  const valorPendente = pendentes.reduce((soma, r) => soma + r.liquido, ZERO);
  const qtdPagos = resgates.length - pendentes.length;

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6 sm:p-8">
      <Link href="/" className="text-sm underline">← Início</Link>

      {/* ===== Cabecalho ===== */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Transparência</h1>
          <p className="text-sm opacity-70">Sururote Digital · dados lidos direto da blockchain</p>
        </div>
        {confere !== undefined && (
          <span
            className={`rounded-full px-3 py-1 text-sm font-medium ${
              confere ? "bg-green-600/15 text-green-600" : "bg-red-600/15 text-red-600"
            }`}
            title="Sururotes ganhos − trocados por reais = em circulação"
          >
            {confere ? "✔ Contas conferem" : "✘ Contas não conferem"}
          </span>
        )}
      </header>

      {/* ===== Como funciona (fechado por padrao) ===== */}
      <details className="group rounded-xl border p-4">
        <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
          Como a moeda funciona
          <span className="text-sm opacity-60 transition group-open:rotate-180">▼</span>
        </summary>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          {PASSOS.map((p) => (
            <div key={p.numero} className="rounded-lg border p-3 text-sm">
              <span className="mb-2 flex h-7 w-7 items-center justify-center rounded-full bg-green-700 font-bold text-white">
                {p.numero}
              </span>
              {p.texto}
            </div>
          ))}
        </div>
      </details>

      {/* ===== Numeros principais: 2 x 2 ===== */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Cartao
          titulo="Casca entregue"
          valor={`${totalKg?.toString() ?? "..."} kg`}
          resumo="Soma de todas as entregas, de todas as marisqueiras"
          explicacao="Toda a casca de sururu entregue ao banco comunitário desde o início. Cada entrega tem a foto da pesagem guardada no IPFS."
        />
        <Cartao
          titulo="Sururotes ganhos"
          valor={`${formatar(emitido)} SURU`}
          resumo="Pagos às marisqueiras pela casca entregue"
          explicacao="Cada kg de casca entregue vira Sururotes para a marisqueira. É a renda que a moeda gerou na comunidade (1 SURU = R$ 1,00)."
        />
        <Cartao
          titulo="Em circulação"
          valor={`${formatar(circulacao)} SURU`}
          resumo={`O banco precisa ter R$ ${formatar(circulacao)} em caixa`}
          explicacao="Sururotes que ainda estão com marisqueiras e comerciantes. Como qualquer um pode pedir para trocar por reais, o banco precisa ter esse valor guardado: é o lastro da moeda."
        />
        <Cartao
          titulo="Trocados por reais"
          valor={`${formatar(resgatado)} SURU`}
          resumo={`Devolvidos pelos comerciantes · taxa do banco: ${formatar(taxas)} SURU`}
          explicacao="Sururotes que os comerciantes devolveram ao banco em troca de reais, pagos por PIX. A pequena taxa fica no fundo do banco comunitário."
        />
      </div>

      {/* ===== Entregas (largura toda) ===== */}
      <section className="rounded-xl border p-5">
        <h2 className="mb-3 text-lg font-semibold">Entregas de casca (marisqueira → banco)</h2>
        {entregas.length === 0 ? (
          <p className="text-sm opacity-70">Nenhuma entrega ainda.</p>
        ) : (
          <ul className="divide-y">
            {entregas.slice(0, 10).map((e, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  Marisqueira {curto(e.marisqueira)} entregou <strong>{e.kg.toString()} kg</strong>
                </span>
                {ehCid(e.comprovante) ? (
                  <a
                    href={`${GATEWAY_IPFS}${e.comprovante}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded border px-3 py-1 text-sm hover:bg-white/10"
                  >
                    📷 ver foto da pesagem
                  </a>
                ) : (
                  <span className="text-sm opacity-50">sem foto (dado de teste)</span>
                )}
                <span className="font-medium text-green-600">+{formatar(e.valor)} SURU</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ===== Trocas por reais, com o resumo do PIX junto ===== */}
      <section className="rounded-xl border p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Trocas por reais (comerciante → banco)</h2>
            {resgates.length > 0 && (
              <p className="text-sm opacity-70">
                O banco já pagou {qtdPagos} de {resgates.length}{" "}
                {resgates.length === 1 ? "troca" : "trocas"} por PIX
              </p>
            )}
          </div>
          {resgates.length > 0 && (
            <span
              className={`rounded-full px-3 py-1 text-sm font-medium ${
                pendentes.length === 0
                  ? "bg-green-600/15 text-green-600"
                  : "bg-amber-500/15 text-amber-500"
              }`}
            >
              {pendentes.length === 0
                ? "✔ Tudo pago"
                : `Falta pagar R$ ${formatar(valorPendente)}`}
            </span>
          )}
        </div>
        {resgates.length === 0 ? (
          <p className="text-sm opacity-70">Nenhuma troca ainda.</p>
        ) : (
          <ul className="divide-y">
            {resgates.slice(0, 10).map((r) => (
              <li key={r.id.toString()} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  #{r.id.toString()} · Comerciante {curto(r.comerciante)} trocou{" "}
                  <strong>{formatar(r.valor)} SURU</strong>
                </span>
                {r.hashPix ? (
                  <span
                    className="rounded-full bg-green-600/15 px-3 py-1 text-sm text-green-600"
                    title={`Hash do comprovante: ${r.hashPix}`}
                  >
                    PIX pago ✔
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-500/15 px-3 py-1 text-sm text-amber-500">
                    aguardando PIX
                  </span>
                )}
                <span className="font-medium">recebe R$ {formatar(r.liquido)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ===== Verificador ===== */}
      <section className="space-y-3 rounded-xl border p-5">
        <div>
          <h2 className="text-lg font-semibold">Verificar um comprovante de PIX</h2>
          <p className="text-sm opacity-70">
            Escolha o PDF: a conferência é feita no seu navegador, nada é enviado.
          </p>
        </div>
        <input
          type="file"
          accept="application/pdf,image/*"
          className="block w-full text-sm file:mr-4 file:cursor-pointer file:rounded file:border-0 file:bg-blue-600 file:px-4 file:py-2 file:font-medium file:text-white hover:file:bg-blue-700"
          onChange={(e) => verificar(e.target.files?.[0])}
        />
        {verificacao && (
          <div className="space-y-1 text-sm">
            {verificacao.resgate ? (
              <p className="rounded bg-green-600/15 p-3 text-green-600">
                ✔ <strong>{verificacao.nome}</strong> é o comprovante verdadeiro da troca
                #{verificacao.resgate.id.toString()}: PIX de R$ {formatar(verificacao.resgate.liquido)} para
                o comerciante {curto(verificacao.resgate.comerciante)}.
              </p>
            ) : (
              <p className="rounded bg-red-600/15 p-3 text-red-600">
                ✘ <strong>{verificacao.nome}</strong> não corresponde a nenhum PIX registrado. Ou não é um
                comprovante do banco, ou foi alterado.
              </p>
            )}
            <p className="break-all text-xs opacity-60">Hash calculado: {verificacao.hash}</p>
          </div>
        )}
      </section>

      {/* ===== Por que confiar (fechado por padrao) ===== */}
      <details className="group rounded-xl border p-5 text-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between text-base font-semibold">
          Por que dá para confiar nos comprovantes
          <span className="text-sm opacity-60 transition group-open:rotate-180">▼</span>
        </summary>
        <div className="mt-3 space-y-2">
          <p>
            <strong>Foto da pesagem:</strong> fica no IPFS. O endereço do link é calculado a partir do
            conteúdo da própria foto. Se alguém trocar a foto, o endereço muda e não bate mais com o que
            está registrado na blockchain.
          </p>
          <p>
            <strong>Comprovante do PIX:</strong> tem dados pessoais (LGPD), por isso o arquivo fica com o
            banco comunitário e só a impressão digital dele (hash SHA-256) vai para a blockchain. Para
            auditar, peça o PDF ao banco e use o verificador. No Windows também dá para calcular com
            <code className="mx-1">Get-FileHash comprovante.pdf -Algorithm SHA256</code>.
          </p>
        </div>
      </details>
    </main>
  );
}

function Cartao({
  titulo,
  valor,
  resumo,
  explicacao,
}: {
  titulo: string;
  valor: string;
  resumo?: string;
  explicacao?: string;
}) {
  return (
    <div className="rounded-xl border p-5">
      <p className="text-sm opacity-70">{titulo}</p>
      <p className="mt-1 text-4xl font-bold">{valor}</p>
      {resumo && <p className="mt-1 text-sm opacity-80">{resumo}</p>}
      {explicacao && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer opacity-60 hover:opacity-100">o que significa?</summary>
          <p className="mt-1 opacity-80">{explicacao}</p>
        </details>
      )}
    </div>
  );
}