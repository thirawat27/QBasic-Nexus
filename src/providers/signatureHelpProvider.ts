/**
 * QBasic Nexus - Provider: Signature Help
 * Displays parameter hints when the user types a function call
 */

/**
 * QBasic Nexus - Provider: Signature Help
 * Displays parameter hints when the user types a function call
 */

import vscode = require('vscode');
import { findActiveSignature, getSignatureEntry } from '../shared/signatureCatalog';

// Cache SignatureInformation objects — they are immutable (label/params/docs
// never change at runtime) so we build them once and reuse.
const _sigCache = new Map();

function _getOrBuildSig(cacheKey, signatureName, signatureData) {
  if (_sigCache.has(cacheKey)) return _sigCache.get(cacheKey);

  const sig = new vscode.SignatureInformation(
    signatureData.label || `${signatureName}(${signatureData.params.join(', ')})`,
  );
  sig.parameters = signatureData.params.map(
    (p) => new vscode.ParameterInformation(p),
  );
  sig.documentation = new vscode.MarkdownString(signatureData.documentation);
  _sigCache.set(cacheKey, sig);
  return sig;
}

class QBasicSignatureHelpProvider {
  provideSignatureHelp(document, position) {
    const lineText = document.lineAt(position).text;
    const textBefore = lineText.substring(0, position.character);

    const signatureContext = findActiveSignature(textBefore);
    if (!signatureContext) return null;

    const signatureData = getSignatureEntry(
      signatureContext.name,
      signatureContext.kind,
    );

    if (!signatureData || !Array.isArray(signatureData.params)) return null;

    const help = new vscode.SignatureHelp();
    const cacheKey = `${signatureContext.kind}:${signatureContext.name}`;
    help.signatures = [_getOrBuildSig(cacheKey, signatureContext.name, signatureData)];
    help.activeSignature = 0;
    if (signatureData.isFirstOptional) {
      // Without the first parameter, until there is one argument too many for that.
      const params = signatureData.params.slice(1);
      help.signatures.unshift(
        _getOrBuildSig(`${cacheKey}:short`, signatureContext.name, { ...signatureData, params }),
      );
      if (signatureContext.activeParameter >= params.length) help.activeSignature = 1;
    }
    help.activeParameter = Math.min(
      signatureContext.activeParameter,
      Math.max(0, signatureData.params.length - 1),
    );

    return help;
  }
}

export {
  QBasicSignatureHelpProvider,
};
