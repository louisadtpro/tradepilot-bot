// Point d'entrée pour empaqueter le SDK officiel Anthropic en script classique (extension + userscript)
import Anthropic from "@anthropic-ai/sdk";
globalThis.VP = globalThis.VP || {};
globalThis.VP.Anthropic = Anthropic;
