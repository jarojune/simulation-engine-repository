# @simengr/protocol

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
