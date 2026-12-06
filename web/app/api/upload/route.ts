import { NextResponse } from "next/server";

// Recebe a foto da pesagem do navegador e envia para o IPFS pela Pinata.
// A chave (PINATA_JWT) fica so no servidor e nunca vai para o navegador.
export async function POST(request: Request) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) {
    return NextResponse.json({ erro: "PINATA_JWT nao configurado no .env.local" }, { status: 500 });
  }

  const dados = await request.formData();
  const arquivo = dados.get("arquivo");
  if (!(arquivo instanceof File)) {
    return NextResponse.json({ erro: "Nenhum arquivo enviado" }, { status: 400 });
  }
  if (!arquivo.type.startsWith("image/")) {
    return NextResponse.json({ erro: "Envie uma imagem (foto da pesagem)" }, { status: 400 });
  }
  if (arquivo.size > 4 * 1024 * 1024) {
    return NextResponse.json({ erro: "Imagem maior que 4 MB" }, { status: 400 });
  }

  const envio = new FormData();
  envio.append("file", arquivo);
  envio.append("network", "public");
  envio.append("name", `pesagem-${Date.now()}-${arquivo.name}`);

  const resposta = await fetch("https://uploads.pinata.cloud/v3/files", {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}` },
    body: envio,
  });

  if (!resposta.ok) {
    const texto = await resposta.text();
    return NextResponse.json({ erro: `A Pinata recusou o envio: ${texto}` }, { status: 502 });
  }

  const json = await resposta.json();
  return NextResponse.json({ cid: json.data.cid });
}