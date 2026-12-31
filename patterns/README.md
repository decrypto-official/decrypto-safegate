# patterns/

A pattern answers one question: on a contract of this shape, where do I look to find out whether someone has this power? Which storage slot, which function, which account field, which Token-2022 extension.

A pattern is data. It says where to look and how to read the answer. Whether the answer is good or bad is decided elsewhere.

One file reads every token of that shape. Thousands of tokens share `Ownable`, so `evm/admin-ownable.json` reads them all.

To add one, copy the closest existing file, then follow [CONTRIBUTING.md](../CONTRIBUTING.md) §5. `schema.json` describes the format, and `npm run validate` checks it.

A shape no pattern reads is never "safe". It shows as `UNKNOWN`, or as a function we could not read. See [METHODOLOGY.md](../METHODOLOGY.md) §6 and §7.
