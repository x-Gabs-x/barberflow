# BarberFlow

Sistema de gestão operacional para barbearias. A equipe registra atendimentos e pagamentos; a recepção confere os registros; e o dono acompanha os repasses e fecha o caixa do dia. O BarberFlow calcula os totais pela API e mantém os preços e percentuais aplicados em cada atendimento para preservar o histórico.

O aplicativo tem versões Web e mobile. A experiência é voltada à equipe da barbearia: clientes não fazem agendamentos pelo sistema e pagamentos não são processados pelo BarberFlow.

## Funcionalidades

- **Atendimentos:** dono e barbeiro registram cliente, serviços e produtos extras em uma única venda, com total calculado pela API. Na Web e em tablets, o novo atendimento abre em um modal; em celulares, mantém o fluxo atual. Os preços são gravados no atendimento, sem alterar vendas antigas quando o catálogo muda.
- **Produtos e serviços:** o dono cadastra nomes, preços e situação ativa. Não há controle de estoque. Nomes de serviços e produtos não podem se repetir na mesma barbearia, ignorando maiúsculas/minúsculas e espaços no início ou no fim.
- **Clientes:** busca e cadastro durante o atendimento. O dono pode anonimizar dados pessoais; os registros financeiros e atendimentos antigos são mantidos.
- **Pagamento e comprovante:** suporta dinheiro, Pix, cartão e pagamentos divididos. Para dinheiro, informa-se o valor recebido e a API calcula o troco. No atendimento e na correção da recepção, é possível fotografar ou selecionar um comprovante JPG, PNG ou PDF.
- **Agenda e horário:** exibe os atendimentos e respeita o horário de funcionamento ao iniciar um atendimento. No mobile do barbeiro, um atendimento sem cliente tem cinco minutos para a seleção; se o prazo vencer, a API verifica as condições antes de removê-lo.
- **Escote e fechamento:** o dono configura o escote de serviços de cada profissional, inclusive o próprio; mudanças são registradas no histórico e valem para novos atendimentos. Para produtos, a parte do vendedor é fixa: 40% para parceiro e 50% quando o dono vende. O fechamento apresenta valores da barbearia e de cada profissional, formas de pagamento, troco e saldo em dinheiro.
- **Equipe e acesso:** o dono aprova pedidos de entrada, gerencia a equipe e pode redefinir a senha de barbeiro ou recepção com uma senha temporária válida por 24 horas e troca obrigatória no próximo acesso.
- **Notificações:** o usuário pode limpar as notificações, que são movidas para a lixeira e podem ser restauradas individualmente.
- **Sessão e rascunho:** a sessão e o rascunho do atendimento podem ser retomados após fechar ou recarregar o app. O access token é renovado pela API enquanto a sessão for válida. Na Web, a sessão e os rascunhos usam `localStorage`; no mobile, as credenciais e os rascunhos ficam no SecureStore.

### Perfis de usuário

- **Dono:** configura os dados e horários da barbearia, gerencia serviços, produtos e equipe, define escotes, registra atendimentos, anonimiza clientes e confirma ou devolve fechamentos.
- **Barbeiro parceiro:** acompanha a própria agenda e os repasses, registra atendimentos, seleciona clientes, informa serviços e produtos e anexa comprovantes.
- **Recepção:** consulta os atendimentos, corrige registros pendentes, anexa comprovantes pela câmera ou por arquivo e valida ou rejeita atendimentos com justificativa.

### Fluxo de atendimento e fechamento

1. O dono ou barbeiro inicia um atendimento e registra cliente, serviços, produtos e pagamento. O aplicativo pode manter um rascunho local para recuperação.
2. O atendimento é encaminhado à recepção, que confere os dados e o comprovante, e valida ou rejeita o registro. Um registro rejeitado pode ser corrigido.
3. O dono revisa o fechamento diário, com totais por forma de pagamento e profissional, participação da barbearia, troco e saldo em dinheiro; depois confirma ou devolve para correção.

## Escopo atual

O BarberFlow não oferece agendamento feito pelo cliente, processamento de pagamentos, controle de estoque ou redefinição da senha do dono por e-mail.

## Componentes

- `app/`: aplicativo web e mobile desenvolvido com Expo, React Native e TypeScript.
- `api/`: serviço backend desenvolvido com Node.js e Express.
- `Supabase`: PostgreSQL para os dados, Auth para autenticação e Storage para os comprovantes.
- `api/sql/`: scripts SQL das fases do projeto, incluindo tabelas, políticas e funções usadas pela API. O projeto Supabase precisa estar configurado com o esquema correspondente antes de executar a aplicação.

## Requisitos

- Node.js LTS e npm instalados.
- Acesso à internet para instalar as dependências.
- Projeto Supabase configurado com as tabelas e funções SQL usadas pela aplicação.

## Executar localmente

O backend e o aplicativo são processos separados. Para desenvolver, abra **dois terminais** na raiz do repositório: deixe a API rodando em um e inicie o Expo no outro.

### 1. Configurar e iniciar a API

No primeiro terminal, entre na pasta `api`:

```powershell
cd .\api
npm install
```

Crie o arquivo `api/.env` localmente, com as credenciais do seu projeto Supabase:

```env
SUPABASE_URL=https://seu-projeto.supabase.co
SUPABASE_SECRET_KEY=sua-chave-secreta-do-supabase
PORT=3000
```

Substitua os valores de exemplo pelas credenciais do ambiente de desenvolvimento. **Nunca compartilhe a chave secreta, publique-a no repositório ou a coloque em variáveis `EXPO_PUBLIC_*`.** O arquivo `.env` é local e ignorado pelo Git.

Ainda dentro de `api`, inicie o backend:

```powershell
npm run dev
```

A mensagem `API rodando em http://localhost:3000` indica que o servidor iniciou. Acesse `http://localhost:3000/saude` para verificar a conexão com o Supabase; a resposta esperada é `{"ok":true,"banco":"conectado"}`.

Mantenha esse terminal aberto. Se a porta padrão estiver ocupada, defina outra porta na variável `PORT` do `api/.env`.

### 2. Instalar e iniciar o aplicativo Expo

Abra um **segundo terminal** na raiz do repositório e entre na pasta `app`:

```powershell
cd .\app
npm install
npx expo start
```

O terminal do Expo exibirá um QR code e atalhos:

- **Navegador:** pressione `w` para abrir a versão Web.
- **Celular com Expo Go:** instale o Expo Go, conecte o celular e o computador à mesma rede Wi-Fi e leia o QR code.
- **Emulador Android/iOS:** inicie o emulador e use o atalho indicado pelo Expo.

Mantenha também o terminal do Expo aberto. Para encerrar qualquer um dos processos, use `Ctrl+C no terminal correspondente`.

#### Endereço da API no aplicativo

Por padrão, o app usa a porta `3000` no computador que iniciou o Expo. Na Web, `localhost` normalmente funciona. Em um celular físico, o `localhost` do aparelho não é o computador: se a API não for encontrada, configure `EXPO_PUBLIC_API_URL` **no terminal do Expo**, usando o endereço IPv4 do computador na rede local:

```powershell
$env:EXPO_PUBLIC_API_URL = "http://192.168.1.10:3000"
npx expo start
```

Troque `192.168.1.10` pelo IPv4 real do computador e confirme que o firewall permite a conexão à porta da API. Essa variável contém apenas o endereço do backend; **não coloque credenciais ou chaves nela**. O valor definido dessa forma vale somente para aquele terminal.

### Testes da API

Para executar os testes da API que não dependem de serviços externos:

```powershell
cd .\api
node --test test\*.test.js
```

`npm test` executa também um teste de integração com PostgreSQL em Docker; para ele, o Docker Desktop precisa estar instalado e em execução.

### Testes do aplicativo

Em outro terminal:

```powershell
cd .\app
npm test
npx tsc --noEmit
npm run lint
```

## Segurança

- Mantenha credenciais, tokens e dados de acesso fora do repositório.
- Não inclua arquivos `.env` nem valores secretos em documentação, código ou capturas de tela.
- Se uma credencial for exposta, solicite sua revogação e substituição ao responsável pelo serviço.
