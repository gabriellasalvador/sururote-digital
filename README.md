# Sururote Digital

Protótipo de moeda social em blockchain inspirado no **Sururote**, a moeda comunitária do bairro Vergel do Lago, em Maceió (AL). O sistema registra a troca de cascas de sururu por moeda, os pagamentos entre membros da comunidade e a conversão da moeda em reais, e qualquer pessoa pode verificar cada uma dessas etapas.

- **Aplicação:** https://sururote-digital.vercel.app
- **Contrato na Sepolia:** [`0xe3Aeb7472532F3f432424446ACA40EcC66c1b453`](https://sepolia.etherscan.io/address/0xe3Aeb7472532F3f432424446ACA40EcC66c1b453)

> Projeto acadêmico desenvolvido na disciplina **Blockchain e Web 3.0 (CPT0040)** do Instituto de Computação da Universidade Federal de Alagoas. Não tem vínculo com o Instituto Mandaver, o IABS ou o Banco Laguna, e não movimenta valores reais: roda na testnet Sepolia, cujas moedas não têm valor.

## Contexto

No Vergel do Lago, as marisqueiras vendem ao projeto social as cascas do sururu, que antes iam parar nas ruas. Em troca, recebem Sururotes, uma moeda social administrada pelo Banco Laguna e aceita em mercados, farmácias e outros comércios credenciados do bairro. Cada Sururote vale R$ 1, e os comerciantes podem trocar a moeda por reais no banco comunitário.

Para uma moeda assim funcionar, a comunidade precisa confiar que cada nota emitida corresponde a uma entrega real e que o banco honra as trocas. Este protótipo mostra como uma blockchain pode tornar essa confiança **verificável**: as emissões, a circulação e os resgates ficam registrados em um contrato público, e cada entrega e cada pagamento vêm acompanhados de um comprovante.

## Como funciona

```mermaid
flowchart LR
    M["Marisqueira"] -- "entrega cascas" --> B["Banco comunitário"]
    B -- "emite SURU + foto da pesagem no IPFS" --> M
    M -- "paga compras em SURU" --> C["Comerciante"]
    C -- "pede troca por reais" --> B
    B -- "paga via PIX e registra o hash do comprovante" --> C
    T["Painel de transparência"] -. "lê os registros do contrato" .-> B
```

1. **Cadastro:** o banco cadastra as marisqueiras e os comerciantes participantes.
2. **Entrega:** o banco pesa as cascas, envia a foto da pesagem para o IPFS e registra o peso junto com o identificador da foto (CID). O contrato então emite os Sururotes correspondentes.
3. **Circulação:** a marisqueira usa os Sururotes para pagar compras nos comércios cadastrados.
4. **Resgate:** o comerciante pede a troca de Sururotes por reais. A taxa é descontada e os Sururotes saem de circulação.
5. **Pagamento:** o banco faz o PIX fora da blockchain e registra no contrato o hash SHA-256 do comprovante. Quem tem o arquivo pode conferir no painel de transparência se ele é o mesmo que foi registrado.

## Usando a aplicação publicada

A **página de transparência** funciona sem carteira: https://sururote-digital.vercel.app/transparencia. Ela mostra a casca entregue, os Sururotes emitidos e em circulação, o histórico de entregas com a foto de cada pesagem e as trocas por reais com o status do PIX.

Para testar o **verificador de comprovante**, baixe os PDFs fictícios da pasta [`blockchain/dados-teste`](blockchain/dados-teste) e selecione um deles na página:

- `comprovante-pix-teste.pdf` corresponde a um pagamento registrado e é reconhecido como verdadeiro (✔);
- qualquer outro arquivo, ou o mesmo PDF alterado, não corresponde a nenhum pagamento (✘).

Os painéis do banco, da marisqueira e do comerciante exigem a MetaMask na rede Sepolia e uma conta cadastrada pelo banco comunitário. Uma conta não cadastrada consegue ver a transparência, mas não recebe nem envia Sururotes.

## Regras garantidas pelo contrato

| Regra | Como é garantida |
|---|---|
| Só o banco emite Sururotes | Controle de papéis (OpenZeppelin AccessControl) |
| Toda emissão tem comprovante | Uma entrega sem o CID da foto da pesagem é rejeitada |
| Limite mensal por marisqueira | Até 150 kg por mês, somados automaticamente pelo contrato |
| A moeda circula só na comunidade | Transferências envolvendo contas não cadastradas ou suspensas são bloqueadas |
| Taxa de resgate transparente | Taxa padrão de 1% (máximo de 10%), registrada em cada resgate |
| Cada resgate é pago uma única vez | O registro de um segundo pagamento para o mesmo resgate é rejeitado |

## Comprovantes e privacidade

- **Foto da pesagem:** é pública. Fica armazenada no IPFS e seu CID é gravado junto com a entrega. As fotos não devem mostrar rostos nem documentos.
- **Comprovante do PIX:** contém dados pessoais, então nunca é publicado (LGPD). Somente o hash SHA-256 do arquivo vai para a blockchain. A verificação no painel é feita no próprio navegador, e o arquivo não é enviado a nenhum servidor.
- **Nomes dos membros:** a blockchain guarda apenas endereços de carteira. Para se organizar, o banco pode dar um nome a cada membro no próprio painel, mas esse nome fica salvo só no navegador do banco e nunca é publicado.
- **Limite da verificação:** o hash prova que o comprovante não foi alterado depois do registro, mas não prova sozinho que o PIX aconteceu.

## Tecnologias

| Camada | Ferramentas |
|---|---|
| Contrato | Solidity 0.8.28, OpenZeppelin 5 (ERC-20 e AccessControl) |
| Desenvolvimento e testes | Hardhat 2, Mocha e Chai |
| Rede | Ethereum Sepolia (testnet); Hardhat Network para desenvolvimento local |
| Interface | Next.js 16, React, Tailwind CSS 4, hospedada na Vercel |
| Integração com a blockchain | wagmi 2, viem, MetaMask |
| Armazenamento de fotos | IPFS via Pinata |

## Estrutura do repositório

```
sururote-digital/
├── blockchain/
│   ├── contracts/SururoteDigital.sol   # contrato da moeda
│   ├── test/SururoteDigital.test.js    # testes automatizados
│   ├── scripts/deploy.js               # publica o contrato e gera web/lib/contrato.json
│   ├── scripts/popular.js              # cria dados de demonstração na rede local
│   └── dados-teste/                    # comprovantes e fotos fictícios
└── web/
    ├── app/                            # páginas: início, banco, marisqueira, comerciante e transparência
    ├── app/api/upload/                 # envio das fotos ao IPFS
    └── lib/                            # endereço, rede, bloco inicial e ABI do contrato; configuração do wagmi
```

O arquivo `web/lib/contrato.json` define qual contrato o site usa. No repositório, ele aponta para o contrato publicado na Sepolia.

## Como executar localmente

**Pré-requisitos:** Node.js 20 ou superior, Git, navegador com a extensão MetaMask e uma conta gratuita no [Pinata](https://pinata.cloud) (necessária apenas para enviar fotos).

**1. Clonar e instalar as dependências**

```bash
git clone https://github.com/gabriellasalvador/sururote-digital.git
cd sururote-digital/blockchain
npm install
cd ../web
npm install
```

**2. Configurar o Pinata:** crie o arquivo `web/.env.local` com o token gerado em *API Keys* no Pinata:

```
PINATA_JWT=seu_token_aqui
```

Esse arquivo é ignorado pelo Git e não deve ser compartilhado.

**3. Iniciar o site**

```bash
cd web
npm run dev
```

Acesse http://localhost:3000. Sem outras mudanças, o site usa o contrato publicado na Sepolia.

### Opção: blockchain local

Para testar sem depender da Sepolia, rode uma blockchain no próprio computador. O deploy local sobrescreve `web/lib/contrato.json`, então não faça commit desse arquivo depois.

```bash
# terminal 1 (deixe aberto)
cd blockchain
npm run chain

# terminal 2
cd blockchain
npm run deploy:local
npm run popular   # opcional: cria entregas, pagamentos e resgates de exemplo
```

Na MetaMask, adicione uma rede com RPC `http://127.0.0.1:8545`, chain ID `31337` e moeda `ETH`. Depois, importe as chaves privadas das contas que aparecem no terminal 1:

| Conta | Papel |
|---|---|
| #0 | Banco comunitário |
| #1 | Marisqueira |
| #2 | Comerciante |
| #3 | Pessoa de fora da comunidade |

> As chaves do Hardhat são públicas e servem apenas para testes. Nunca as use em redes reais.

Sempre que reiniciar a blockchain local, use a opção **Apagar dados de atividade e nonce** nas configurações da MetaMask para evitar erros de transação.

### Opção: publicar o próprio contrato na Sepolia

É preciso uma conta da MetaMask criada só para isso, com um pouco de Sepolia ETH obtido em um faucet. A URL do RPC e a chave privada dessa conta ficam guardadas no Hardhat, fora do repositório:

```bash
cd blockchain
npx hardhat vars set SEPOLIA_RPC_URL       # ex.: https://ethereum-sepolia-rpc.publicnode.com
npx hardhat vars set SEPOLIA_PRIVATE_KEY   # chave da conta que será o banco
npm run deploy:sepolia
```

O script grava o novo endereço e o bloco do deploy em `web/lib/contrato.json`. A conta usada no deploy passa a ser o banco comunitário, e as marisqueiras e os comerciantes são cadastrados pelo painel do banco.

## Testes

```bash
cd blockchain
npm test
```

São 16 testes, organizados em quatro grupos: entregas de casca, pagamentos entre membros, resgates e comprovante do PIX.

## Autoras

**Gabriella Salvador** e **Elis Siqueira**, Instituto de Computação, Universidade Federal de Alagoas.

## Referências

- [Instituto lança moeda social Sururote para beneficiar moradores do Vergel](https://www.tnh1.com.br/noticia/nid/instituto-lanca-moeda-social-sururote-para-beneficiar-moradores-do-vergel/) (TNH1, 2021)
- [Parceria com Portobello transforma casca de sururu de AL em revestimento](https://movimentoeconomico.com.br/estados/alagoas/2025/12/14/parceria-com-portobello-transforma-casca-de-sururu-de-al-em-revestimento/) (Movimento Econômico, 2025)
- [Para frear o sumiço do sururu, Maceió terá cultivo sustentável nas lagoas](https://movimentoeconomico.com.br/estados/alagoas/2026/03/29/para-frear-o-sumico-do-sururu-maceio-tera-cultivo-sustentavel-nas-lagoas/) (Movimento Econômico, 2026)
