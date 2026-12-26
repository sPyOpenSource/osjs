import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

// Per-model cooldown timestamps after hitting 429 / RESOURCE_EXHAUSTED quota limits
const modelCooldownUntil = new Map<string, number>();

// Dedicated v1beta client for Gemini 3.8 TTS (gemini-3.8-flash-lite-tts)
const audioAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    })
  : null;

function cleanSpokenRadioText(raw: string): string {
  return String(raw || "")
    .replace(/^(Race Engineer|Pit Wall|Trackside Crew)\s*:\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isQuotaExhaustedError(err: any): { isQuota: boolean; cooldownMs: number } {
  const errMsg = String(err?.message || err || "");
  const isQuota =
    err?.status === 429 ||
    errMsg.includes('"code":429') ||
    errMsg.includes("RESOURCE_EXHAUSTED") ||
    errMsg.toLowerCase().includes("quota");
  if (!isQuota) return { isQuota: false, cooldownMs: 0 };
  const delayMatch = errMsg.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)s/i);
  const cooldownMs = delayMatch
    ? Math.min(Math.max(parseInt(delayMatch[1], 10) * 1000, 60_000), 12 * 3600_000)
    : 30 * 60_000;
  return { isQuota: true, cooldownMs };
}

async function synthesizeRadioVoice(spokenText: string): Promise<{ audioBase64?: string; audioMimeType?: string }> {
  const ttsModel = "gemini-3.8-flash-lite-tts";
  if (!audioAi || !spokenText || (modelCooldownUntil.get(ttsModel) ?? 0) > Date.now()) {
    return {};
  }
  try {
    const interaction = await audioAi.interactions.create({
      model: ttsModel,
      input: [
        {
          type: "text",
          text: spokenText,
          annotations: [
            {
              type: "speech_metadata",
              style: "Calm, crisp Formula 1 race engineer over pit wall team radio, concise and urgent",
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: "en-US",
            voice: "Charon",
          },
        ],
      },
      store: false,
    });
    const audio = interaction.output_audio;
    if (audio?.data) {
      return {
        audioBase64: audio.data,
        audioMimeType: audio.mime_type || "audio/wav",
      };
    }
  } catch (err: any) {
    const { isQuota, cooldownMs } = isQuotaExhaustedError(err);
    if (isQuota) {
      modelCooldownUntil.set(ttsModel, Date.now() + cooldownMs);
    }
  }
  return {};
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route for Gemini Race Engineer (with telemetry critique + optional real TTS radio voice)
  app.post("/api/race-engineer", async (req, res) => {
    const { trackName = "track", carName = "car", speed = 0, sector = 1, lap = 1, trackPosition = 1, eventType = "telemetry", lapTimes = [], upgrades = {}, tts = false } = req.body || {};
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        let defaultFeedback = `Trackside Crew: "Copy that, watch the rumble strips on the exit."`;
        let defaultAdvice = "Stay focused on conserving cornering speed.";

        if (eventType === "crashed") {
          defaultFeedback = `Trackside Crew: "Tough impact! Let's check the suspension damage. Get back on track when clear."`;
        } else if (eventType === "won race") {
          defaultFeedback = `Trackside Crew: "P1! What a drive! You absolutely dominated the circuit."`;
        } else if (eventType === "perfect apex cornering") {
          defaultFeedback = `Trackside Crew: "Exquisite apex, sector times look green. Keep feeding the throttle smoothly!"`;
        } else if (eventType === "setup advice") {
          defaultFeedback = `Trackside Crew: "For ${trackName}, upgrading the Drivetrain and Aerodynamics will maximize high-speed stability."`;
        }

        const spokenText = cleanSpokenRadioText(defaultFeedback);
        return res.json({
          feedback: defaultFeedback,
          advice: defaultAdvice,
          spokenText
        });
      }

      const ai = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `You are a professional Formula 1 / GT3 Race Engineer (Crew Chief) in the style of Real Racing 3, speaking to your driver over the team radio.
Current Context:
Running on Licensed Track: ${trackName} (a real-world circuit: Spa-Francorchamps, Silverstone, Monza, Bathurst Mount Panorama, or Suzuka).
Driving: ${carName} (e.g. Porsche 911 GT3 RS, Ferrari LaFerrari, McLaren P1, Aston Martin Valkyrie) with these car upgrades installed: ${JSON.stringify(upgrades || {})}.
Telemetry info:
- Speed: ${speed} km/h
- Current Track Sector: ${sector}
- Current Lap: ${lap}
- Race Position: ${trackPosition}
- Event Context: ${eventType} (This triggered the engineer communication, e.g. "crashed", "speeding through straight", "perfect apex cornering", "running wide", "won race", or "setup advice" requested in the garage).
- History of lap times: ${JSON.stringify(lapTimes || [])}

Instructions:
- Give a highly immersive, authentic racing comment. Put yourself on the pit wall, watching live telemetry.
- Refer to real-world features of the track if relevant (e.g., Eau Rouge or Blanchimont at Spa, Copse or Maggots-Becketts at Silverstone, Curva Grande or Parabolica at Monza, Dipper or Skyline at Bathurst).
- Keep it highly professional, short, and realistic (max 2 sentences).
- Avoid overly dramatic or generic AI hype. Use crisp motorsport jargon (e.g., oversteer, understeer, dirty air, tyre degradation, curb loading, sector split, trail braking, hitting the apex, short shifting).

Please respond strictly in a single JSON block with "feedback" and "advice" fields. Example:
{
  "feedback": "Outstanding speed through Copse! Copied green in sector 1, keep pushing.",
  "advice": "Apply light trail braking early to settle the nose into Maggots."
}
`;

      // Skip models currently cooling down after hitting quota/rate limits (avoids repeated 429 errors & latency)
      let response;
      const modelsToTry = ["gemini-3.5-flash", "gemini-flash-latest", "gemini-3.1-flash-lite"];
      const now = Date.now();
      let lastError: any = null;

      for (const model of modelsToTry) {
        if ((modelCooldownUntil.get(model) ?? 0) > now) {
          continue;
        }
        // Try up to 2 times only for transient non-quota hiccups
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            response = await ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                responseMimeType: "application/json",
              }
            });
            if (response) {
              break;
            }
          } catch (err: any) {
            lastError = err;
            const errMsg = String(err?.message || err || "");
            const isQuotaError =
              err?.status === 429 ||
              errMsg.includes('"code":429') ||
              errMsg.includes("RESOURCE_EXHAUSTED") ||
              errMsg.toLowerCase().includes("quota");

            if (isQuotaError) {
              // Parse server retryDelay (e.g. "39679s") or default to 30 minutes
              const delayMatch = errMsg.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)s/i);
              const cooldownMs = delayMatch
                ? Math.min(Math.max(parseInt(delayMatch[1], 10) * 1000, 60_000), 12 * 3600_000)
                : 30 * 60_000;
              modelCooldownUntil.set(model, Date.now() + cooldownMs);
              break; // Never retry immediately on quota exhaustion
            }

            if (attempt < 2) {
              await new Promise(resolve => setTimeout(resolve, 150));
            }
          }
        }
        if (response) break;
      }

      if (!response) {
        throw lastError || new Error("All race engineer models are temporarily unavailable.");
      }

      const responseText = response.text || "{}";
      let feedback = "Pit Wall: Sounding clear. Keep hitting those markers.";
      let advice = "Focus on carrying speed through the mid-corner transitions.";
      try {
        const parsed = JSON.parse(responseText.trim());
        feedback = parsed.feedback || feedback;
        advice = parsed.advice || advice;
      } catch {
        feedback = responseText;
        advice = "Keep the throttle pinned out of the chicane.";
      }

      const spokenText = cleanSpokenRadioText(feedback);
      const voice = tts ? await synthesizeRadioVoice(spokenText) : {};
      res.json({
        feedback,
        advice,
        spokenText,
        ...voice
      });
    } catch (error: any) {
      // Gracefully handle Gemini API transient limits / high demand to keep user immersion flawless
      console.log("Telemetry Radio Info: Gemini API offline or exhausted. Seamlessly activating high-fidelity offline telemetry feedback loop.");
      
      let fallbackFeedback = `Pit Wall: "Telemetry receiver active on ${trackName || "circuit"}. Signal strength 100%."`;
      let fallbackAdvice = "Watch your tire temperatures and maintain a consistent slip angle.";

      if (eventType === "crashed") {
        fallbackFeedback = `Race Engineer: "Big impact! Let's check the steering and suspension alignment. Get back on track when clear."`;
        fallbackAdvice = "Ensure no critical aerodynamic balance was lost in the gravel trap.";
      } else if (eventType === "won race") {
        fallbackFeedback = `Race Engineer: "P1! What a stellar campaign behind the wheel of the ${carName || "machine"}! Pure class!"`;
        fallbackAdvice = "Excellent drive! Cool down the brakes and bring her back to the parc fermé.";
      } else if (eventType === "perfect apex cornering") {
        fallbackFeedback = `Race Engineer: "Fabulous apex! Sector splits are green. You're extracting maximum mechanical grip here."`;
        fallbackAdvice = "Keep feeding the throttle smoothly as the steering wheel unwinds.";
      } else if (eventType === "running wide") {
        fallbackFeedback = `Race Engineer: "We notice you're pushing track limits. Ease off the throttle early to avoid understeer."`;
        fallbackAdvice = "Try dragging the brake a split second longer to load the front tires.";
      } else if (eventType === "speeding through straight") {
        fallbackFeedback = `Race Engineer: "Great exit! Sector time is flying down the straight. Let's make this lap record count."`;
        fallbackAdvice = "Look deep into the braking zone, identify your turn-in marker.";
      } else if (eventType === "setup advice") {
        fallbackFeedback = `Race Engineer: "For the unique speed curves at ${trackName || "this circuit"}, low-speed traction is paramount."`;
        fallbackAdvice = "Consider upgrading your Drivetrain and Aerodynamics to optimize high-speed downforce and response.";
      }

      const spokenText = cleanSpokenRadioText(fallbackFeedback);
      const voice = tts ? await synthesizeRadioVoice(spokenText) : {};
      res.json({
        feedback: fallbackFeedback,
        advice: fallbackAdvice,
        spokenText,
        ...voice
      });
    }
  });

  // Serve static assets in production, otherwise Vite dev server
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
