#!/usr/bin/env bash
# Ensaio local e efêmero. Não lê credenciais nem URLs de bancos existentes.
set -euo pipefail
cd "$(dirname "$0")"
runtime=${CONTAINER_ENGINE:-docker}
image=localhost/libera-ensaio-prisma:33
"$runtime" build -t "$image" -f Dockerfile.ensaio .
db=$("$runtime" run --detach --network none --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_DB=ensaio_prisma -e POSTGRES_HOST_AUTH_METHOD=trust \
  docker.io/library/postgres:17-alpine -c listen_addresses=127.0.0.1)
trap '"$runtime" rm -fv "$db" >/dev/null' EXIT
for n in {1..45}; do
  if "$runtime" exec "$db" pg_isready -h 127.0.0.1 -U postgres -d ensaio_prisma -q; then break; fi
  sleep 1
done
# Apenas o contêiner de teste compartilha a rede de loopback do banco.
tar -cf - schema.prisma prisma.config.ts complemento.sql ensaio.sql matriz.sql disputa.mts executar.sh |
  "$runtime" run --rm -i --network "container:$db" "$image" sh -ec 'tar -xf - && sh executar.sh'
