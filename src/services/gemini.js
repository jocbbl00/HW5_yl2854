import { GoogleGenerativeAI } from '@google/generative-ai';
import { CSV_TOOL_DECLARATIONS } from './csvTools';
import { JSON_TOOL_DECLARATIONS } from './jsonTools';

const genAI = new GoogleGenerativeAI(process.env.REACT_APP_GEMINI_API_KEY || '');

const MODEL = 'gemini-flash-latest';

const SEARCH_TOOL = { googleSearch: {} };
const CODE_EXEC_TOOL = { codeExecution: {} };

export const CODE_KEYWORDS = /\b(plot|chart|graph|analyz|statistic|regression|correlat|histogram|visualiz|calculat|compute|run code|write code|execute|pandas|numpy|matplotlib|csv|data)\b/i;

// ── Image Generation via Gemini Code Execution ───────────────────────────────
// Uses the available model with codeExecution tool to generate images via Python.

export const generateImageFromPrompt = async (prompt, anchorImageData = null) => {
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools: [{ codeExecution: {} }],
  });

  const imagePrompt = `Write and EXECUTE a Python script using matplotlib to draw a visually stunning image based on this description: "${prompt}". 

CRITICAL REQUIREMENTS:
- YOU MUST EXECUTE THIS CODE USING THE CODE EXECUTION TOOL. DO NOT JUST RETURN TEXT!
- Use matplotlib with creative techniques (shapes, gradients, colors, patterns)
- Make it visually impressive, highly detailed, and colorful
- Use plt.savefig() and plt.show() to output the image
- DO NOT include the actual python code in your text response — only briefly describe the image after executing.`;

  const requestParts = [{ text: imagePrompt }];
  if (anchorImageData) {
    requestParts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: anchorImageData,
      }
    });
  }

  try {
    const result = await model.generateContent({ contents: [{ role: 'user', parts: requestParts }] });
    const response = result.response;
    const parts = response.candidates?.[0]?.content?.parts || [];

    // Look for generated images and clean text (skip code/execution parts)
    let imageData = null;
    const textParts = [];

    for (const part of parts) {
      if (part.inlineData && part.inlineData.mimeType?.startsWith('image/')) {
        imageData = {
          mimeType: part.inlineData.mimeType,
          data: part.inlineData.data,
        };
      }
      // Only include plain text — skip executableCode and codeExecutionResult
      if (part.text && !part.executableCode && !part.codeExecutionResult) {
        // Filter out text that looks like raw code blocks
        const cleaned = part.text.replace(/```[\s\S]*?```/g, '').trim();
        if (cleaned) textParts.push(cleaned);
      }
    }

    // Build a clean text response (no code)
    let textResponse = textParts.join('\n').trim();
    // Remove any leftover "import" or "plt." lines that leak through
    textResponse = textResponse
      .split('\n')
      .filter((line) => !line.match(/^\s*(import |from |plt\.|fig|ax\.|np\.)/))
      .join('\n')
      .trim();

    return { imageData, textResponse: textResponse || '🎨 Image generated!' };
  } catch (err) {
    console.error('Image generation via code execution failed:', err);
    throw new Error(`Image generation failed: ${err.message}`);
  }
};

let cachedPrompt = null;

async function loadSystemPrompt() {
  if (cachedPrompt) return cachedPrompt;
  try {
    const res = await fetch('/prompt_chat.txt');
    cachedPrompt = res.ok ? (await res.text()).trim() : '';
  } catch {
    cachedPrompt = '';
  }
  return cachedPrompt;
}

// Yields:
//   { type: 'text', text }           — streaming text chunks
//   { type: 'fullResponse', parts }  — when code was executed; replaces streamed text
//   { type: 'grounding', data }      — Google Search metadata
//
// fullResponse parts: { type: 'text'|'code'|'result'|'image', ... }
//
// useCodeExecution: pass true to use codeExecution tool (CSV/analysis),
//                   false (default) to use googleSearch tool.
// Note: Gemini does not support both tools simultaneously.
export const streamChat = async function* (history, newMessage, imageParts = [], useCodeExecution = false) {
  const systemInstruction = await loadSystemPrompt();
  const tools = useCodeExecution ? [CODE_EXEC_TOOL] : [SEARCH_TOOL];
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools,
  });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const chatHistory = systemInstruction
    ? [
      {
        role: 'user',
        parts: [{ text: `Follow these instructions in every response:\n\n${systemInstruction}` }],
      },
      { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
      ...baseHistory,
    ]
    : baseHistory;

  const chat = model.startChat({ history: chatHistory });

  const parts = [
    { text: newMessage },
    ...imageParts.map((img) => ({
      inlineData: { mimeType: img.mimeType || 'image/png', data: img.data },
    })),
  ].filter((p) => p.text !== undefined || p.inlineData !== undefined);

  const result = await chat.sendMessageStream(parts);

  // Stream text chunks for live display
  for await (const chunk of result.stream) {
    const chunkParts = chunk.candidates?.[0]?.content?.parts || [];
    for (const part of chunkParts) {
      if (part.text) yield { type: 'text', text: part.text };
    }
  }

  // After stream: inspect all response parts
  const response = await result.response;
  const allParts = response.candidates?.[0]?.content?.parts || [];

  const hasCodeExecution = allParts.some(
    (p) =>
      p.executableCode ||
      p.codeExecutionResult ||
      (p.inlineData && p.inlineData.mimeType?.startsWith('image/'))
  );

  if (hasCodeExecution) {
    // Build ordered structured parts to replace the streamed text
    const structuredParts = allParts
      .map((p) => {
        if (p.text) return { type: 'text', text: p.text };
        if (p.executableCode)
          return {
            type: 'code',
            language: p.executableCode.language || 'PYTHON',
            code: p.executableCode.code,
          };
        if (p.codeExecutionResult)
          return {
            type: 'result',
            outcome: p.codeExecutionResult.outcome,
            output: p.codeExecutionResult.output,
          };
        if (p.inlineData)
          return { type: 'image', mimeType: p.inlineData.mimeType, data: p.inlineData.data };
        return null;
      })
      .filter(Boolean);

    yield { type: 'fullResponse', parts: structuredParts };
  }

  // Grounding metadata (search sources)
  const grounding = response.candidates?.[0]?.groundingMetadata;
  if (grounding) {
    console.log('[Search grounding]', grounding);
    yield { type: 'grounding', data: grounding };
  }
};

// ── Function-calling chat for CSV tools ───────────────────────────────────────
// Gemini picks a tool + args → executeFn runs it client-side (free) → Gemini
// receives the result and returns a natural-language answer.
//
// executeFn(toolName, args) → plain JS object with the result
// Returns the final text response from the model.

export const chatWithCsvTools = async (history, newMessage, csvHeaders, executeFn) => {
  const systemInstruction = await loadSystemPrompt();
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools: [{ functionDeclarations: CSV_TOOL_DECLARATIONS }],
  });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  // Include column names so the model can match user intent to exact column names
  const msgWithContext = csvHeaders?.length
    ? `[CSV columns: ${csvHeaders.join(', ')}]\n\n${newMessage}`
    : newMessage;

  const contents = systemInstruction
    ? [
      {
        role: 'user',
        parts: [{ text: `Follow these instructions in every response:\n\n${systemInstruction}` }],
      },
      { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
      ...baseHistory,
      { role: 'user', parts: [{ text: msgWithContext }] },
    ]
    : [...baseHistory, { role: 'user', parts: [{ text: msgWithContext }] }];

  const charts = [];
  const toolCalls = [];

  let result = await model.generateContent({ contents });
  let response = result.response;

  for (let round = 0; round < 5; round++) {
    const modelParts = response.candidates?.[0]?.content?.parts || [];
    const funcCall = modelParts.find((p) => p.functionCall);
    if (!funcCall) break;

    const { name, args } = funcCall.functionCall;
    console.log('[CSV Tool]', name, args);
    const toolResult = executeFn(name, args);
    console.log('[CSV Tool result]', toolResult);

    toolCalls.push({ name, args, result: toolResult });
    if (toolResult?._chartType) charts.push(toolResult);

    // IMPORTANT: Preserve entire model parts (including thoughtSignature)
    contents.push({
      role: 'model',
      parts: modelParts,
    });
    contents.push({
      role: 'user',
      parts: [{ functionResponse: { name, response: { result: toolResult } } }],
    });

    result = await model.generateContent({ contents });
    response = result.response;
  }

  // Safely extract text from the final response
  let finalText = '';
  try {
    finalText = response.text();
  } catch {
    const finalParts = response.candidates?.[0]?.content?.parts || [];
    finalText = finalParts.filter((p) => p.text).map((p) => p.text).join('\n');
  }
  if (!finalText && toolCalls.length) finalText = 'Done! I used the tools above to process your request.';
  if (!finalText) finalText = 'I processed your request but had no additional commentary.';

  return { text: finalText, charts, toolCalls };
};

// ── Function-calling chat for JSON tools (YouTube channel data) ──────────────
// Uses generateContent directly (not startChat) to avoid "Failed to parse stream" SDK bug.

export const chatWithJsonTools = async (history, newMessage, executeFn) => {
  const systemInstruction = await loadSystemPrompt();
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools: [{ functionDeclarations: JSON_TOOL_DECLARATIONS }],
  });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const contents = systemInstruction
    ? [
      {
        role: 'user',
        parts: [{ text: `Follow these instructions in every response:\n\n${systemInstruction}` }],
      },
      { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
      ...baseHistory,
      { role: 'user', parts: [{ text: newMessage }] },
    ]
    : [...baseHistory, { role: 'user', parts: [{ text: newMessage }] }];

  const charts = [];
  const videoCards = [];
  const toolCalls = [];

  let result = await model.generateContent({ contents });
  let response = result.response;

  for (let round = 0; round < 5; round++) {
    const modelParts = response.candidates?.[0]?.content?.parts || [];
    const funcCall = modelParts.find((p) => p.functionCall);
    if (!funcCall) break;

    const { name, args } = funcCall.functionCall;
    console.log('[JSON Tool]', name, args);
    const toolResult = executeFn(name, args);
    console.log('[JSON Tool result]', toolResult);

    toolCalls.push({ name, args, result: toolResult });

    if (toolResult?._chartType) charts.push(toolResult);
    if (toolResult?._cardType) videoCards.push(toolResult);

    // IMPORTANT: Preserve the ENTIRE model parts (including thoughtSignature)
    // Gemini 3 requires thoughtSignature to be echoed back exactly.
    contents.push({
      role: 'model',
      parts: modelParts,
    });
    contents.push({
      role: 'user',
      parts: [{ functionResponse: { name, response: { result: toolResult } } }],
    });

    result = await model.generateContent({ contents });
    response = result.response;
  }

  // Safely extract text from the final response
  let text = '';
  try {
    text = response.text();
  } catch {
    // Fallback: extract text parts manually
    const finalParts = response.candidates?.[0]?.content?.parts || [];
    text = finalParts.filter((p) => p.text).map((p) => p.text).join('\n');
  }

  let isGenericDone = false;
  if (!text && toolCalls.length) {
    text = 'Done! I used the tools to process your request.';
    isGenericDone = true;
  }
  if (!text) text = 'I processed your request but had no additional commentary.';

  // If the model was lazy and just returned 'Done!' for a stats request, format it explicitly
  const statsCall = toolCalls.find((tc) => tc.name === 'compute_stats_json');
  if (statsCall && statsCall.result) {
    if (statsCall.result.error) {
      if (isGenericDone || text.includes('Done! I used the tools')) {
        text = `⚠️ **Error:** ${statsCall.result.error}`;
      } else {
        text += `\n\n⚠️ **Error:** ${statsCall.result.error}`;
      }
    } else if (statsCall.result.field) {
      const res = statsCall.result;
      const statsMarkdown = `\n\n📊 **Statistics for \`${res.field}\`**\n` +
        `- **Data Points:** ${res.count}\n` +
        `- **Mean:** ${res.mean}\n` +
        `- **Median:** ${res.median}\n` +
        `- **Std Dev:** ${res.std}\n` +
        `- **Min:** ${Number(res.min).toLocaleString()}\n` +
        `- **Max:** ${Number(res.max).toLocaleString()}`;

      if (isGenericDone || text.includes('Done! I used the tools')) {
        text = statsMarkdown.trim();
      } else {
        text += statsMarkdown;
      }
    }
  }

  return { text, charts, videoCards, toolCalls };
};
