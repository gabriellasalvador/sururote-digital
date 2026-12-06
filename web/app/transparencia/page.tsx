"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { parseAbiItem } from "viem";
import { usePublicClient, useReadContract } from "wagmi";
import { contrato, chainIdContrato } from "@/lib/contrato";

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
        c.getLogs({ address: contrato.address, event: eventoEntrega, fromBlock: ZERO }),
        c.getLogs({ address: contrato.address, event: eventoResgate, fromBlock: ZERO }),
        c.getLogs({ address: contrato.address, event: eventoPagamento, fromBlock: ZERO }),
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
        <Cartao
          titulo="PIX dos resgates"
          valor={`${qtdPagos} de ${resgates.length} pagos`}
          detalhe={`R$ ${formatar(valorPendente)} ainda aguardando pagamento do banco`}
        />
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
          <ul className="space-y-2">
            {entregas.slice(0, 10).map((e, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>Marisqueira {curto(e.marisqueira)} · {e.kg.toString()} kg</span>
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
                  <span className="opacity-60">sem foto (dado de teste)</span>
                )}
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
          <ul className="space-y-2">
            {resgates.slice(0, 10).map((r) => (
              <li key={r.id.toString()} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  #{r.id.toString()} · Comerciante {curto(r.comerciante)} · {formatar(r.valor)} SURU → R$ {formatar(r.liquido)}
                </span>
                {r.hashPix ? (
                  <span className="text-green-600" title={r.hashPix}>
                    pago ✔ (PIX {curto(r.hashPix)})
                  </span>
                ) : (
                  <span className="text-amber-500">aguardando PIX</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Verificar um comprovante de PIX</h2>
        <p className="text-sm opacity-70">
          Escolha o PDF do comprovante. O hash é calculado aqui no seu navegador: o arquivo não é
          enviado para lugar nenhum.
        </p>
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
                ✔ <strong>{verificacao.nome}</strong> corresponde ao pagamento do resgate
                #{verificacao.resgate.id.toString()}: R$ {formatar(verificacao.resgate.liquido)} para o
                comerciante {curto(verificacao.resgate.comerciante)}.
              </p>
            ) : (
              <p className="rounded bg-red-600/15 p-3 text-red-600">
                ✘ Nenhum pagamento registrado na blockchain tem o mesmo hash que{" "}
                <strong>{verificacao.nome}</strong>. O arquivo não é um comprovante registrado ou foi alterado.
              </p>
            )}
            <p className="break-all opacity-70">Hash calculado: {verificacao.hash}</p>
          </div>
        )}
      </section>

      <section className="space-y-2 rounded-lg border p-4 text-sm">
        <h2 className="text-lg font-semibold">Como conferir os comprovantes</h2>
        <p>
          <strong>Foto da pesagem:</strong> fica no IPFS. O endereço do link é calculado a partir do
          conteúdo da própria foto. Se alguém trocar a foto, o endereço muda e não bate mais com o que
          está registrado na blockchain.
        </p>
        <p>
          <strong>Comprovante do PIX:</strong> tem dados pessoais (LGPD), por isso o arquivo fica
          guardado com o banco comunitário e só a impressão digital dele (hash SHA-256) vai para a
          blockchain. Para auditar, peça o PDF ao banco e use o verificador acima. No Windows, também dá
          para calcular com <code className="mx-1">Get-FileHash comprovante.pdf -Algorithm SHA256</code>.
          O resultado tem que ser igual ao hash registrado.
        </p>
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