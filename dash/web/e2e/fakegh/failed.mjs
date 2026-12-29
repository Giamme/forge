// failed.mjs: how a command of the stand-in ends when it does not work: what it writes, and its exit code.
export class Failed extends Error {
  constructor(message, code = 1, stdout = '') {
    super(message)
    this.code = code
    this.stdout = stdout
  }
}
