// Usa somente um container novo, sem rede/portas/volumes do host. Nunca usa .env.
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const nome = `barberflow-parte2-test-${process.pid}-${Date.now()}`;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe','pipe','pipe'] });
const sql = (arquivo) => execFileSync('docker', ['exec','-i',nome,'psql','-U','postgres','-v','ON_ERROR_STOP=1'], {
  input: readFileSync(join(__dirname,'..',arquivo)), encoding: 'utf8', stdio: ['pipe','pipe','pipe'],
});
async function main() {
  let criado = false;
  try {
    docker('run','--pull','never','--rm','-d','--name',nome,'--network','none',
      '--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16');
    criado = true;
    let pronto = false;
    for (let i=0;i<40;i++) {
      try { docker('exec',nome,'pg_isready','-U','postgres'); pronto=true; break; } catch { await new Promise(r=>setTimeout(r,250)); }
    }
    if (!pronto) throw new Error('PostgreSQL de teste não iniciou');
    for (const arquivo of ['test/sql/parte2-fixture.sql','sql/Fase 2/20261207_parte2_sessoes.sql','test/sql/sessoes.test.sql',
      'sql/Fase 2/20261207_z_parte2_clientes.sql','test/sql/clientes.test.sql']) {
      sql(arquivo); console.log(`PASS ${arquivo}`);
    }
  } finally { if (criado) docker('rm','-f',nome); }
}
main().catch(e=>{ console.error(e.stderr?.toString() || e.message); process.exitCode=1; });
