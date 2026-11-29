# Frisket

Escrow for art commissions on [Tari Ootle](https://ootle.tari.com).

A client pays into the artist's desk. The work moves sketch → final. The final
file is delivered encrypted, and the key that opens it is revealed by the same
transaction that pays the artist. The client can't take the art and charge
back; the artist can't take the money and vanish.

- `template/`: the `FrisketDesk` Ootle template (Rust → WASM) and its test suite.
- `scripts/test-template.sh`: runs the template tests in a Linux container.

More soon.

## License

MIT
