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
import { contrato, chainIdContrato, blocoInicial } from "@/lib/contrato";

const BANCO_ROLE = keccak256(toBytes("BANCO_ROLE"));
const MARISQUEIRA = 1;
const COMERCIANTE = 2;
const ZERO = BigInt(0);

const eventoCadastro = parseAbiItem(
  "event MembroCadastrado(address indexed conta, uint8 tipo)"
);
const eventoResgate = parseAbiItem(
  "event Resgatado(uint256 indexed id, address indexed comerciante, uint256 valor, uint256 liquido, uint256 taxa)"
);
const eventoPagamento = parseAbiItem(
  "event PagamentoRegistrado(uint256 indexed id, bytes32 hashComprovante)"
);

// Estilo do botao de escolher arquivo (verde, igual aos outros botoes do painel)
const ESTILO_ARQUIVO =
  "block w-full text-sm file:mr-4 file:cursor-pointer file:rounded file:border-0 file:bg-green-700 file:px-4 file:py-2 file:font-medium file:text-white hover:file:bg-green-800";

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

// Apelidos dos membros: ficam SO no navegador do banco (localStorage), nunca na blockchain,
// porque tudo o que vai para a blockchain e publico e nao pode ser apagado (LGPD).
type Apelidos = Record<string, string>;
const CHAVE_APELIDOS = `sururote-apelidos-${chainIdContrato}-${contrato.address.toLowerCase()}`;

function lerApelidos(): Apelidos {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_APELIDOS) ?? "{}") as Apelidos;
  } catch {
    return {};
  }
}

function salvarApelidos(apelidos: Apelidos) {
  try {
    localStorage.setItem(CHAVE_APELIDOS, JSON.stringify(apelidos));
  } catch {
    // sem localStorage (modo privado, por exemplo): os nomes so nao ficam salvos
  }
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

type Membro = {
  conta: `0x${string}`;
  tipo: number;
  suspenso: boolean;
  kgNoMes: bigint;
  saldo: bigint;
};

type ResgatePendente = { id: bigint; comerciante: string; valor: bigint; liquido: bigint };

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
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const ocupado = isPending || confirmando || enviandoFoto;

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

  // O aviso de sucesso some sozinho depois de 6 segundos
  useEffect(() => {
    if (!(confirmado && aviso)) return;
    const temporizador = setTimeout(() => setAviso(""), 6000);
    return () => clearTimeout(temporizador);
  }, [confirmado, aviso]);

  // ---------- Membros (eventos MembroCadastrado) e resgates a pagar ----------
  const [membros, setMembros] = useState<Membro[]>([]);
  const [pendentes, setPendentes] = useState<ResgatePendente[]>([]);

  // ---------- Apelidos (so neste navegador) ----------
  const [apelidos, setApelidos] = useState<Apelidos>({});
  useEffect(() => {
    setApelidos(lerApelidos());
  }, []);

  function definirApelido(conta: string, nome: string) {
    const novos = { ...apelidos };
    const limpo = nome.trim();
    if (limpo) novos[conta.toLowerCase()] = limpo;
    else delete novos[conta.toLowerCase()];
    setApelidos(novos);
    salvarApelidos(novos);
  }

  // "Dona Maria (0x105c…B246)" ou so "0x105c…B246" quando nao tem nome
  function nomeDe(conta: string) {
    const apelido = apelidos[conta.toLowerCase()];
    return apelido ? `${apelido} (${curto(conta)})` : curto(conta);
  }

  function editarApelido(conta: string) {
    const atual = apelidos[conta.toLowerCase()] ?? "";
    const nome = window.prompt(
      `Nome para ${curto(conta)} (fica salvo só neste navegador). Deixe vazio para apagar.`,
      atual
    );
    if (nome !== null) definirApelido(conta, nome);
  }

  useEffect(() => {
    const c = cliente;
    if (!c) return;
    async function carregar() {
      if (!c) return;
      const [logs, logsResgate, logsPagamento] = await Promise.all([
        c.getLogs({ address: contrato.address, event: eventoCadastro, fromBlock: blocoInicial }),
        c.getLogs({ address: contrato.address, event: eventoResgate, fromBlock: blocoInicial }),
        c.getLogs({ address: contrato.address, event: eventoPagamento, fromBlock: blocoInicial }),
      ]);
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

      // Resgates que ainda nao tem pagamento registrado
      const pagos = new Set(logsPagamento.map((l) => (l.args.id ?? ZERO).toString()));
      setPendentes(
        logsResgate
          .map((l) => ({
            id: l.args.id ?? ZERO,
            comerciante: l.args.comerciante ?? "",
            valor: l.args.valor ?? ZERO,
            liquido: l.args.liquido ?? ZERO,
          }))
          .filter((r) => !pagos.has(r.id.toString()))
      );
    }
    carregar();
  }, [cliente, confirmado]);

  // ---------- Campos dos formularios ----------
  const [novoEndereco, setNovoEndereco] = useState("");
  const [novoNome, setNovoNome] = useState("");
  const [novoTipo, setNovoTipo] = useState(MARISQUEIRA);
  const [marisqueiraEscolhida, setMarisqueiraEscolhida] = useState("");
  const [kgTexto, setKgTexto] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [chaveFoto, setChaveFoto] = useState(0); // muda para limpar o campo de arquivo
  const [resgateEscolhido, setResgateEscolhido] = useState("");
  const [pdfPix, setPdfPix] = useState<File | null>(null);
  const [chavePdf, setChavePdf] = useState(0);
  const [precoTexto, setPrecoTexto] = useState("");
  const [limiteTexto, setLimiteTexto] = useState("");
  const [taxaTexto, setTaxaTexto] = useState("");

  // Depois de cada transacao confirmada, atualiza os parametros e limpa os arquivos escolhidos
  useEffect(() => {
    if (confirmado) {
      atualizarPreco();
      atualizarLimite();
      atualizarTaxa();
      setFoto(null);
      setChaveFoto((k) => k + 1);
      setPdfPix(null);
      setChavePdf((k) => k + 1);
      setResgateEscolhido("");
    }
  }, [confirmado, atualizarPreco, atualizarLimite, atualizarTaxa]);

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
  const resgatePix = pendentes.find((r) => r.id.toString() === resgateEscolhido);

  // 1) confere se o contrato aceita a entrega, 2) envia a foto para o IPFS, 3) registra com o CID
  async function registrarEntregaComFoto() {
    if (!cliente || !address || !escolhida || kg === null || !foto) return;
    setErro("");
    setAviso("");
    reset();

    // 1. Simula com um CID provisorio, para nao enviar a foto se a entrega for recusada
    try {
      await cliente.simulateContract({
        ...contrato,
        functionName: "registrarEntrega",
        args: [marisqueiraEscolhida, kg, "simulacao"],
        account: address,
      });
    } catch (e) {
      setErro(mensagemErro(e));
      return;
    }

    // 2. Envia a foto pela rota /api/upload (a chave da Pinata fica no servidor)
    let cid: string | null = null;
    setEnviandoFoto(true);
    try {
      const dados = new FormData();
      dados.append("arquivo", foto);
      const resposta = await fetch("/api/upload", { method: "POST", body: dados });
      const json = (await resposta.json()) as { cid?: string; erro?: string };
      if (!resposta.ok || !json.cid) throw new Error(json.erro ?? "falha no envio");
      cid = json.cid;
    } catch (e) {
      setErro(`Não foi possível enviar a foto para o IPFS: ${(e as Error).message}`);
    } finally {
      setEnviandoFoto(false);
    }
    if (!cid) return;

    // 3. Registra a entrega na blockchain junto com o CID da foto
    enviar(
      "registrarEntrega",
      [marisqueiraEscolhida, kg, cid],
      `Entrega de ${kgTexto} kg registrada, com a foto da pesagem no IPFS!`
    );
  }

  // Calcula o hash do PDF do PIX no navegador e registra o pagamento do resgate
  async function registrarPagamentoPix() {
    if (!pdfPix || !resgatePix) return;
    const hashPix = await sha256DoArquivo(pdfPix);
    enviar(
      "registrarPagamento",
      [resgatePix.id, hashPix],
      `Pagamento do resgate #${resgatePix.id.toString()} registrado com o comprovante do PIX!`
    );
  }

  const temMensagem = enviandoFoto || isPending || confirmando || (confirmado && !!aviso) || !!erro;

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8 pb-32">
      <Link href="/" className="text-sm underline">← Início</Link>
      <h1 className="text-2xl font-bold">Painel do banco</h1>

      {/* Mensagens da ultima transacao: fixas na parte de baixo da tela, visiveis em qualquer rolagem */}
      {temMensagem && (
        <div className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
          <div className="w-full max-w-md space-y-2">
            {enviandoFoto && <Toast cor="amarelo">Enviando a foto para o IPFS...</Toast>}
            {isPending && <Toast cor="amarelo">Confirme na MetaMask...</Toast>}
            {confirmando && <Toast cor="amarelo">Aguardando o bloco...</Toast>}
            {confirmado && aviso && (
              <Toast cor="verde" aoFechar={() => setAviso("")}>
                {aviso}
              </Toast>
            )}
            {erro && (
              <Toast cor="vermelho" aoFechar={() => setErro("")}>
                {erro}
              </Toast>
            )}
          </div>
        </div>
      )}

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
              {nomeDe(m.conta)} {m.suspenso ? "(suspensa)" : ""}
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
        <div className="space-y-1">
          <p className="text-sm">Foto da pesagem (sem rostos nem documentos)</p>
          <input
            key={chaveFoto}
            type="file"
            accept="image/*"
            className={ESTILO_ARQUIVO}
            onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
          />
          <p className="text-xs opacity-70">
            A foto vai para o IPFS, que é público. O código dela (CID) fica registrado na blockchain
            junto com a entrega.
          </p>
        </div>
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
          disabled={!escolhida || kg === null || !foto || ocupado}
          onClick={registrarEntregaComFoto}
        >
          {enviandoFoto ? "Enviando a foto..." : "Registrar entrega"}
        </button>
      </section>

      {/* ===== Resgates a pagar (PIX) ===== */}
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">Resgates a pagar (PIX)</h2>
        {pendentes.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum resgate aguardando pagamento.</p>
        ) : (
          <>
            <ul className="space-y-1">
              {pendentes.map((r) => (
                <li key={r.id.toString()} className="flex justify-between text-sm">
                  <span>
                    #{r.id.toString()} · Comerciante {nomeDe(r.comerciante)} · {formatar(r.valor)} SURU
                  </span>
                  <span>
                    pagar <strong>R$ {formatar(r.liquido)}</strong>
                  </span>
                </li>
              ))}
            </ul>
            <select
              className="w-full rounded border bg-transparent p-2"
              value={resgateEscolhido}
              onChange={(e) => setResgateEscolhido(e.target.value)}
            >
              <option value="">Qual resgate você já pagou?</option>
              {pendentes.map((r) => (
                <option key={r.id.toString()} value={r.id.toString()}>
                  #{r.id.toString()} · R$ {formatar(r.liquido)} para {nomeDe(r.comerciante)}
                </option>
              ))}
            </select>
            <div className="space-y-1">
              <p className="text-sm">Comprovante do PIX (PDF)</p>
              <input
                key={chavePdf}
                type="file"
                accept="application/pdf,image/*"
                className={ESTILO_ARQUIVO}
                onChange={(e) => setPdfPix(e.target.files?.[0] ?? null)}
              />
              <p className="text-xs opacity-70">
                O comprovante não é enviado para lugar nenhum: o site calcula só a impressão digital
                dele (hash SHA-256), que vai para a blockchain. Guarde o PDF original com o banco.
              </p>
            </div>
            <button
              className="rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50"
              disabled={!resgatePix || !pdfPix || ocupado}
              onClick={registrarPagamentoPix}
            >
              Registrar pagamento
            </button>
          </>
        )}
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
        <input
          className="w-full rounded border bg-transparent p-2"
          placeholder="Nome da pessoa (opcional). Ex.: Dona Maria"
          value={novoNome}
          onChange={(e) => setNovoNome(e.target.value)}
        />
        <p className="text-xs opacity-70">
          O nome fica salvo só neste navegador, para o banco se organizar. Na blockchain, que é
          pública, vai apenas o endereço da carteira.
        </p>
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
          onClick={() => {
            if (novoNome.trim()) definirApelido(novoEndereco, novoNome);
            enviar(
              "cadastrarMembro",
              [novoEndereco, novoTipo],
              novoNome.trim() ? `${novoNome.trim()} cadastrada(o)!` : "Membro cadastrado!"
            );
            setNovoNome("");
          }}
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
                  {nomeDe(m.conta)} · {m.tipo === MARISQUEIRA ? "Marisqueira" : "Comerciante"}
                  {m.tipo === MARISQUEIRA && ` · ${m.kgNoMes.toString()} kg no mês`}
                  {" · "}
                  {formatar(m.saldo)} SURU
                  {m.suspenso && <strong className="text-red-600"> · suspenso</strong>}
                </span>
                <span className="flex shrink-0 gap-2">
                  <button
                    className="rounded border px-2 py-1"
                    onClick={() => editarApelido(m.conta)}
                  >
                    {apelidos[m.conta.toLowerCase()] ? "Editar nome" : "Dar nome"}
                  </button>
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
                </span>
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

// Aviso flutuante (amarelo: andamento · verde: sucesso · vermelho: erro)
function Toast({
  cor,
  aoFechar,
  children,
}: {
  cor: "amarelo" | "verde" | "vermelho";
  aoFechar?: () => void;
  children: React.ReactNode;
}) {
  const estilos = {
    amarelo: "bg-yellow-100 text-black",
    verde: "bg-green-100 text-black",
    vermelho: "bg-red-100 text-red-800",
  };
  return (
    <div className={`flex items-start justify-between gap-3 rounded-lg p-3 shadow-lg ${estilos[cor]}`}>
      <span>{children}</span>
      {aoFechar && (
        <button
          onClick={aoFechar}
          className="text-lg font-bold leading-none opacity-60 hover:opacity-100"
          aria-label="Fechar"
        >
          ×
        </button>
      )}
    </div>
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