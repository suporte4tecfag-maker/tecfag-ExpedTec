import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(path.join(__dirname, 'data', 'tecfag.db'));

const PERMISSOES_ADMIN = [
  'operacao.retirada',
  'faturamento.visualizar',
  'faturamento.gerar_qr',
  'tokens.visualizar',
  'tokens.revogar',
  'auditoria.visualizar',
  'admin.usuarios',
  'admin.config'
];

function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(senha, salt, 64).toString('hex');
}

// ---- Dados do novo usuário ----
const NOME = 'Jonatas Oliveira';
const LOGIN = 'jonatas';
const EMAIL = 'jonatas.oliveira@tecfag.com.br';
const SENHA = 'Tecfag@123';

const hash = hashSenha(SENHA);
const perms = JSON.stringify(PERMISSOES_ADMIN);

const existente = db.prepare('SELECT id, usuario FROM usuarios WHERE usuario = ?').get(LOGIN);

if (existente) {
  db.prepare('UPDATE usuarios SET nome = ?, email = ?, senha_hash = ?, perfil = ?, permissoes = ?, status = ? WHERE id = ?')
    .run(NOME, EMAIL, hash, 'admin', perms, 'ativo', existente.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(existente.id);
  console.log('Usuário ATUALIZADO: ' + LOGIN);
} else {
  const conflito = db.prepare('SELECT usuario FROM usuarios WHERE email = ?').get(EMAIL);
  if (conflito) {
    console.log('ERRO: o e-mail ' + EMAIL + ' já pertence ao usuário "' + conflito.usuario + '".');
    console.log('Abra o arquivo e troque a constante EMAIL por outro endereço.');
    process.exit(1);
  }

  db.prepare('INSERT INTO usuarios (nome, usuario, email, senha_hash, perfil, permissoes, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(NOME, LOGIN, EMAIL, hash, 'admin', perms, 'ativo');
  console.log('Usuário CRIADO: ' + LOGIN);
}

// ---- Também devolve o acesso do admin ----
const adm = db.prepare('SELECT id, usuario FROM usuarios WHERE usuario = ?').get('admin');
if (adm) {
  db.prepare('UPDATE usuarios SET senha_hash = ?, status = ?, permissoes = ? WHERE id = ?')
    .run(hashSenha(SENHA), 'ativo', perms, adm.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(adm.id);
  console.log('Admin redefinido: admin');
}

console.log('');
console.log('Acesse com:');
console.log('  Usuário: ' + LOGIN);
console.log('  Senha:   ' + SENHA);
console.log('  Perfil:  administrador (todas as ' + PERMISSOES_ADMIN.length + ' permissões)');
console.log('');
console.log('Admin também está com a senha ' + SENHA);
console.log('Troque as duas em Minha conta depois de entrar.');