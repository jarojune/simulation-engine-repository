# @simengr/protocol

## 0.1.2

### Patch Changes

- Updated dependencies [646697f]
  - @simengr/beam@0.2.0

## 0.1.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.
- Updated dependencies
  - @simengr/kernel@0.4.1
  - @simengr/runtime@0.2.1
  - @simengr/beam@0.1.1
  - @simengr/driveline@0.1.1
  - @simengr/heat-grid@0.2.1
  - @simengr/monte-carlo@0.2.1
  - @simengr/particle-lab@0.2.1
  - @simengr/pipe-network@0.1.1
  - @simengr/piston-lab@0.2.1
  - @simengr/quanta-exchange@0.2.1
  - @simengr/thermal-network@0.2.1
  - @simengr/vibration-lab@0.1.1

## 0.1.0

First release. The `simengr` command and its JSON protocol. Node 22.12 or later only.

- `simengr serve` drives any engine from another program or language, over newline-delimited JSON
  on stdin and stdout (protocol 1; the specification is
  [docs/protocol.md](https://github.com/jarojune/simulation-engine-repository/blob/main/docs/protocol.md)).
- `simengr replay` replays a run record and compares every checkpoint bit for bit; `simengr sweep`
  runs a batch sweep over parallel workers; `simengr list` describes the engines.
- Ten engines are built in: Heat Grid, Thermal Network, Particle Lab, Piston Lab, Quanta Exchange,
  Monte Carlo, Vibration Lab, Pipe Network, Driveline and Beam. `--engine <package or file>` serves
  others.
- `ProtocolServer` takes a request line and returns the reply line, for a transport of your own.
