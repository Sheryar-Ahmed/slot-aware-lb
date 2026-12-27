#!/usr/bin/env bash
# Needs docker, kind and kubectl.
#   scripts/cluster.sh up                      create the cluster and all approaches
#   scripts/cluster.sh bench [NAME=value ...]  run the benchmark, e.g. LOADS=0.5,0.7
#   scripts/cluster.sh down                    delete the cluster
set -euo pipefail
cd "$(dirname "$0")/.."

cluster=stop-dropping-requests
kube() { kubectl --context "kind-$cluster" "$@"; }

up() {
  docker build -t stop-dropping-requests:dev .
  kind create cluster --name "$cluster" --config deploy/kind.yaml --wait 120s
  kind load docker-image stop-dropping-requests:dev --name "$cluster"
  kube apply -k deploy
  if ! kube -n slot-lb wait deployment --all --for=condition=Available --timeout=240s; then
    kube -n slot-lb get pods -o wide
    kube -n slot-lb logs -l 'app in (envoy-1,haproxy-queue,haproxy-no-queue)' --tail=30 --prefix || true
    exit 1
  fi
  # Available tolerates a few missing pods. The benchmark does not.
  kube -n slot-lb wait pod --all --for=condition=Ready --timeout=120s
  # Envoy looks workers up by name every few seconds, so let every replica see all 12.
  sleep 15
}

bench() {
  kube -n slot-lb delete job bench --ignore-not-found
  if (($#)); then
    kube set env --local -f deploy/bench-job.yaml "$@" -o yaml | kube apply -f -
  else
    kube apply -f deploy/bench-job.yaml
  fi
  kube -n slot-lb wait pod -l job-name=bench --for=condition=Ready --timeout=60s || true
  mkdir -p results
  kube -n slot-lb logs -f job/bench | tee results/cluster.log
  # Following logs hides the exit code, so ask for it.
  kube -n slot-lb wait pod -l job-name=bench --for=jsonpath='{.status.phase}'=Succeeded --timeout=30s
}

down() { kind delete cluster --name "$cluster"; }

command="${1:-}"
case "$command" in
  up | bench | down) shift; "$command" "$@" ;;
  *) echo "usage: $0 up | bench [NAME=value ...] | down" >&2; exit 2 ;;
esac
