// Windows PowerShell 5.1 must discover its own built-in cmdlets when a
// build or release is started from PowerShell 7.
module.exports = function windowsPowerShellEnv(parent = process.env) {
  return Object.fromEntries(Object.entries(parent).filter(([key]) => key.toLowerCase() !== 'psmodulepath'));
};
