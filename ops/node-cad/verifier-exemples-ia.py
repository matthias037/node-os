#!/usr/bin/env python3
"""Rejoue sur le moteur de NØDE CAD chaque exemple `batch {…}` que NØDE IA reçoit.

Usage : python3 -I ops/node-cad/verifier-exemples-ia.py [chemin de node-cad-cli]
  (par défaut ~/.cargo-target/solidcraft/release/node-cad-cli)

Les exemples de l'aide-mémoire et des compétences (`launcher/src/lib/node-cad/ia-aide.ts`) sont
recopiés par le modèle : un exemple que le moteur refuse lui apprend une erreur. À relancer
après chaque changement de ces exemples et avant de publier une version de NØDE CAD.
Chaque exemple part d'une conception vide, sauf un lot précédé d'une ligne « puis » : il
continue la conception du lot d'avant. Un assemblage doit aussi n'avoir ni conflit, ni erreur
de liaison, ni interférence. Sortie 1 si un exemple échoue.
"""
import json, os, pathlib, subprocess, sys

LAUNCHER = pathlib.Path(__file__).resolve().parents[2] / "launcher"
CLI = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/.cargo-target/solidcraft/release/node-cad-cli")

EXTRAIRE = """
import { AIDE_COMMANDES, COMPETENCES } from "@/lib/node-cad/ia-aide";
const sorties = [];
for (const [ou, texte] of [["base", AIDE_COMMANDES], ...COMPETENCES.map((c) => [c.id, c.texte])]) {
  let avant = "";
  for (const ligne of texte.split("\\n")) {
    if (ligne.startsWith("batch {")) sorties.push({ ou, suite: /(^|\\s)puis$/.test(avant.trim()), batch: JSON.parse(ligne.slice(6)) });
    avant = ligne;
  }
}
process.stdout.write(JSON.stringify(sorties));
"""
exemples = json.loads(subprocess.run(
    ["node", "--no-warnings", "--import", "./tests/resolution.mjs", "--input-type=module", "-"],
    input=EXTRAIRE, capture_output=True, text=True, cwd=LAUNCHER, check=True).stdout)

mcp = subprocess.Popen([CLI, "mcp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
numero = 0


def appel(methode, params):
    global numero
    numero += 1
    mcp.stdin.write(json.dumps({"jsonrpc": "2.0", "id": numero, "method": methode, "params": params}) + "\n")
    mcp.stdin.flush()
    while True:
        r = json.loads(mcp.stdout.readline())
        if r.get("id") == numero:
            return r


def outil(nom, args):
    r = appel("tools/call", {"name": nom, "arguments": args})
    texte = "".join(c.get("text", "") for c in r.get("result", {}).get("content", []))
    try:
        return json.loads(texte)
    except ValueError:
        return texte


appel("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "verifier-exemples-ia", "version": "1"}})
mcp.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
mcp.stdin.flush()

echecs = 0
for e in exemples:
    if not e.get("suite"):
        outil("new_design", {})
    r = outil("batch", e["batch"])
    ok = isinstance(r, dict) and r.get("ok") is True
    detail = "" if ok else str(r)[:300]
    if ok and any(c["command"].startswith("joint.") for c in e["batch"]["commands"]):
        j = outil("execute", {"command": "joint.list", "params": {}})
        i = outil("execute", {"command": "inspect.interference", "params": {}})
        detail = f"dof {[d['dof'] for d in j['dof']]}, {len(j['conflicts'])} conflit(s), {len(j['errors'])} erreur(s), {i['count']} interférence(s)"
        ok = not j["conflicts"] and not j["errors"] and i["count"] == 0
    echecs += 0 if ok else 1
    print(f"{'ok ' if ok else 'ÉCHEC'} {e['ou']:12} {len(e['batch']['commands']):3} commandes  {detail}")

mcp.stdin.close()
mcp.terminate()
print(f"{len(exemples) - echecs}/{len(exemples)} exemples rejoués sans erreur.")
sys.exit(1 if echecs else 0)
