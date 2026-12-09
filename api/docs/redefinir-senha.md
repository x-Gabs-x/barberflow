# Redefinir senha (dono) e senha temporária

Responsável: Zac. Depende da tela "Criar nova senha" e do `PATCH /me/senha` (Georgio).

## Fluxo

1. O dono abre **Equipe**, toca em **Redefinir senha** de um parceiro ou da recepção e confirma.
2. A API gera uma senha temporária (10 caracteres, letras e números, sem `0 O 1 l I`) que vale **24 horas**.
3. O dono passa a senha pessoalmente. Ela aparece só uma vez na tela.
4. A pessoa entra com CPF e senha temporária. O login responde `trocar_senha: true` e o app vai para `/acesso/nova-senha`.
5. Enquanto não criar a senha nova, a API só libera as rotas `/me`. As outras respondem `403 trocar_senha_obrigatoria`.
6. A tela do Georgio chama `PATCH /me/senha`. A rota troca a senha no Auth e chama `limparSenhaTemporaria(usuarioId)`, que libera o resto do app.

Depois de 24 horas sem troca, o login com a senha temporária responde `401 senha_temporaria_expirada` e o dono precisa redefinir de novo.

## Banco

Usa as colunas criadas em `api/sql/Fase 2/22112026_fase2.sql`:

| Campo | Uso |
| --- | --- |
| `usuario.trocar_senha` | `true` desde a redefinição até a senha nova ser criada |
| `usuario.senha_temporaria_expira_em` | Fim da validade da senha temporária |
| `historico_senha` | Registra quem redefiniu a senha de quem e quando |

## `POST /equipe/:id/redefinir-senha` (só dono)

`:id` é o id do **vínculo** (o mesmo `id` de `GET /equipe`). Não tem corpo.

Resposta `200`:

```json
{
  "ok": true,
  "usuario": { "id": "uuid", "nome_completo": "Rafael Souza" },
  "senha_temporaria": "k7PqR2mXa9",
  "expira_em": "2026-12-07T15:00:00.000Z"
}
```

No modo demo (`x-dev-perfil`), a resposta também traz `"demonstracao": true` e nenhuma senha é alterada.

Erros:

| Status | `erro` | Quando |
| --- | --- | --- |
| 400 | `redefinicao_nao_permitida` | Alvo é o dono (ou o próprio dono) |
| 403 | `sem_permissao` | Quem chamou não é o dono |
| 404 | `nao_encontrado` | Vínculo não existe, não está ativo ou é de outra barbearia |
| 502 | `falha_redefinir_senha` | O Supabase Auth recusou: nada foi alterado |
| 500 | `falha_redefinir_senha` | A senha mudou, mas a troca obrigatória não foi marcada: redefinir de novo |

## `POST /auth/login`

A resposta inclui `token` e `refresh_token` para manter a sessão válida, além do campo `trocar_senha` (`true` ou `false`). O app vai para `/acesso/nova-senha` quando ele é `true`.

## Renovação da sessão

O app envia `POST /auth/refresh` com `{ "refresh_token": "..." }` quando a API rejeita um access token expirado. A resposta contém o novo `token` e o novo `refresh_token`; o app persiste os dois e repete a chamada original. Um refresh token inválido ou expirado exige novo login. O `PATCH /me/senha` também devolve um novo par de tokens após a troca obrigatória.

Novo erro: `401 senha_temporaria_expirada`. Ele só aparece quando a senha digitada está certa, mas a temporária já expirou.

## O que o `PATCH /me/senha` precisa fazer (Georgio)

- O middleware deixa passar tudo em `/me` mesmo com `trocar_senha`, e preenche `req.usuario.trocar_senha`.
- Depois de trocar a senha no Auth (`supabase.auth.admin.updateUserById(req.usuario.id, { password })`), chame:

```js
const { limparSenhaTemporaria } = require('../servicos/redefinir-senha');
await limparSenhaTemporaria(req.usuario.id);
```

- Sugestão: quando `req.usuario.trocar_senha` for `true`, não exigir a senha atual. A pessoa acabou de entrar com a temporária e o token já prova isso.
- Depois do `200`, o app pode mandar para `rotaDoPerfil(perfil)`.
- Se a tela ficar em outro caminho, troque a constante `ROTA_NOVA_SENHA` em `app/src/app/acesso/login.tsx`.
