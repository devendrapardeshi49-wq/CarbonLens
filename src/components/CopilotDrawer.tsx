import React, { useState } from 'react';
import { Globe, MessageSquareText, Send, Sparkles, X } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { COPILOT_PRESETS } from '../data/mockData';
import { CopilotMessage, LanguageCode } from '../types';
import { formatCo2e, formatInr } from '../utils/calculations';

export const CopilotDrawer: React.FC = () => {
  const {
    copilotOpen,
    setCopilotOpen,
    language,
    setLanguage,
    trustScore,
    totals,
    leakAlerts,
    recommendations,
    business,
  } = useCarbonLens();

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<CopilotMessage[]>([]);

  const preset = COPILOT_PRESETS[language];

  const generateReply = (question: string, lang: LanguageCode): string => {
    const q = question.toLowerCase();
    const topRec = [...recommendations].sort((a, b) => a.paybackMonths - b.paybackMonths)[0];
    const topLeak = leakAlerts[0];

    if (q.includes('apfc') || q.includes('power factor')) {
      if (lang === 'hi') {
        return `APFC कैपेसिटर बैंक मुख्य रूप से रिएक्टिव पावर पेनल्टी / डिमांड शुल्क बचाता है (~₹1.98 L/वर्ष), न कि बिजली की खपत। इससे प्रत्यक्ष CO₂ कटौती नगण्य (~0.4 t/वर्ष लाइन-लॉस) होती है।`;
      }
      if (lang === 'mr') {
        return `APFC कॅपॅसिटर बँक प्रामुख्याने रिअॅक्टिव्ह पॉवर दंड (~₹1.98 L/वर्ष) वाचवते, सक्रिय वीज नाही. त्यामुळे प्रत्यक्ष CO₂ कपात नगण्य (~0.4 t/वर्ष) असते.`;
      }
      return `APFC power-factor correction saves reactive tariff / demand penalty charges (~₹1.98 L/yr), NOT significant active kWh. Its direct CO₂ reduction is negligible (~0.4 t/yr I²R line losses).`;
    }

    if (q.includes('trust') || q.includes('cts') || q.includes('ट्रस्ट') || q.includes('स्कोअर')) {
      if (lang === 'hi') {
        return `आपका वर्तमान कार्बन ट्रस्ट स्कोर ${trustScore.overall}/100 (${trustScore.grade}) है। मुख्य अलर्ट: ${trustScore.duplicateAlerts.length} डुप्लीकेट चेतावनी और ${trustScore.missingAlerts.length} डेटा गैप। डुप्लीकेट इनवॉइस हटाने और मात्रा (kg) जोड़ने से स्कोर तेजी से बढ़ेगा। (नोट: यह डेटा गुणवत्ता स्कोर है, सरकारी प्रमाणपत्र नहीं।)`;
      }
      if (lang === 'mr') {
        return `तुमचा सध्याचा कार्बन ट्रस्ट स्कोअर ${trustScore.overall}/100 (${trustScore.grade}) आहे. मुख्य सूचना: ${trustScore.duplicateAlerts.length} डुप्लिकेट इशारे आणि ${trustScore.missingAlerts.length} गहाळ माहितीचे मुद्दे. डुप्लिकेट बिल काढून आणि प्रमाण (kg) भरून हा स्कोअर वाढवता येईल.`;
      }
      return `Your Carbon Trust Score is ${trustScore.overall}/100 (${trustScore.grade}, ±${trustScore.uncertaintyBandPercent}% band). Currently there are ${trustScore.duplicateAlerts.length} duplicate/overlap warning(s) and ${trustScore.missingAlerts.length} data gap(s). Resolving duplicate invoice BharatSteel_INV_8841_copy.pdf and adding kg quantity on the lubricants invoice will give the fastest boost. Note: CTS measures data reliability, not formal certification.`;
    }

    if (q.includes('payback') || q.includes('fast') || q.includes('save') || q.includes('वसूल') || q.includes('परतावा') || q.includes('उपाय')) {
      if (lang === 'hi') {
        return `सबसे तेज़ पैसा वसूलने वाला उपाय "${topRec.title}" है। अनुमानित निवेश: ${formatInr(topRec.estimatedInvestmentInr, true)}, वार्षिक बचत: ${formatInr(topRec.expectedAnnualSavingsInr, true)}, पेबैक: ${topRec.paybackMonths.toFixed(1)} महीने और CO₂ कटौती: ${(topRec.expectedReductionKgPerYear / 1000).toFixed(1)} टन/वर्ष।`;
      }
      if (lang === 'mr') {
        return `सर्वात जलद परतावा देणारा उपाय "${topRec.title}" आहे. अंदाजे गुंतवणूक: ${formatInr(topRec.estimatedInvestmentInr, true)}, वार्षिक बचत: ${formatInr(topRec.expectedAnnualSavingsInr, true)}, परतावा कालावधी: ${topRec.paybackMonths.toFixed(1)} महिने आणि कार्बन कपात: ${(topRec.expectedReductionKgPerYear / 1000).toFixed(1)} टन/वर्ष.`;
      }
      return `Your fastest-payback recommendation is "${topRec.title}" — Investment: ${formatInr(topRec.estimatedInvestmentInr)}, Annual Savings: ${formatInr(topRec.expectedAnnualSavingsInr)}, Payback: ${topRec.paybackMonths.toFixed(1)} months (ROI: ${topRec.roiPercent.toFixed(1)}%), cutting ${formatCo2e(topRec.expectedReductionKgPerYear)} per year.`;
    }

    if (q.includes('august') || q.includes('spike') || q.includes('leak') || q.includes('अगस्त') || q.includes('ऑगस्ट')) {
      if (!topLeak) return 'No abnormal monthly spikes are currently flagged.';
      if (lang === 'hi') {
        return `कार्बन लीक डिटेक्टर ने ${topLeak.month} में "${topLeak.metric}" में +${topLeak.variancePercent.toFixed(0)}% उछाल पकड़ा। अतिरिक्त उत्सर्जन ~${formatCo2e(topLeak.estimatedExcessKg)} और अतिरिक्त खर्च ~${formatInr(topLeak.estimatedExcessInr)} रहा। सलाह: ${topLeak.areaToInvestigate}`;
      }
      if (lang === 'mr') {
        return `कार्बन लीक डिटेक्टरने ${topLeak.month} मध्ये "${topLeak.metric}" मध्ये +${topLeak.variancePercent.toFixed(0)}% वाढ नोंदवली. अंदाजे जादा उत्सर्जन ${formatCo2e(topLeak.estimatedExcessKg)} आणि अतिरिक्त खर्च ${formatInr(topLeak.estimatedExcessInr)}. तपासणी: ${topLeak.areaToInvestigate}`;
      }
      return `Our Carbon Leak Detector flagged ${topLeak.month} (${topLeak.metric}) at +${topLeak.variancePercent.toFixed(0)}% above your rolling median — approx. ${formatCo2e(topLeak.estimatedExcessKg)} and ${formatInr(topLeak.estimatedExcessInr)} extra cost. Suggested check: ${topLeak.areaToInvestigate}`;
    }

    if (q.includes('share') || q.includes('buyer') || q.includes('passport') || q.includes('खरीदार') || q.includes('ग्राहक')) {
      if (lang === 'hi') {
        return `आप "Supplier Passport" पेज से अपने खरीदारों (जैसे Hindalco या Tata AutoComp) के साथ अनुमति-आधारित कार्बन रिपोर्ट शेयर कर सकते हैं और तय कर सकते हैं कि Scope 1/2/3 या दस्तावेज़ कौन देख सके।`;
      }
      if (lang === 'mr') {
        return `तुम्ही "Supplier Passport" पानावरून ग्राहकांना (उदा. Hindalco, Tata AutoComp) परवानगी-आधारित कार्बन अहवाल शेअर करू शकता आणि कोणते Scopes व कागदपत्रे दाखवायची ते ठरवू शकता.`;
      }
      return `Open "Supplier Passport" in the sidebar to share a permission-controlled carbon profile with enterprise buyers. You can choose Summary Only vs Full Disclosure, pick which Scopes to share, and export a BRSR-ready summary from "Reports".`;
    }

    if (lang === 'hi') {
      return `${business.businessName} का कुल अनुमानित उत्सर्जन ${totals.totalTonnes.toFixed(1)} tCO₂e/वर्ष है (Scope 1: ${(totals.scope1Kg / 1000).toFixed(1)} t, Scope 2: ${(totals.scope2Kg / 1000).toFixed(1)} t, Scope 3: ${(totals.scope3Kg / 1000).toFixed(1)} t)। संभावित वार्षिक बचत: ${formatInr(totals.potentialAnnualSavingsInr, true)}।`;
    }
    if (lang === 'mr') {
      return `${business.businessName} चे एकूण अंदाजे उत्सर्जन ${totals.totalTonnes.toFixed(1)} tCO₂e/वर्ष आहे (Scope 1: ${(totals.scope1Kg / 1000).toFixed(1)} t, Scope 2: ${(totals.scope2Kg / 1000).toFixed(1)} t, Scope 3: ${(totals.scope3Kg / 1000).toFixed(1)} t). संभाव्य वार्षिक बचत: ${formatInr(totals.potentialAnnualSavingsInr, true)}.`;
    }
    return `Current illustrative footprint for ${business.businessName} is ${totals.totalTonnes.toFixed(1)} tCO₂e/yr (Scope 1: ${(totals.scope1Kg / 1000).toFixed(1)} t, Scope 2: ${(totals.scope2Kg / 1000).toFixed(1)} t, Scope 3: ${(totals.scope3Kg / 1000).toFixed(1)} t). Carbon Trust Score is ${trustScore.overall}/100, and enabled upgrades represent ${formatInr(totals.potentialAnnualSavingsInr, true)}/yr in estimated savings.`;
  };

  const sendMessage = (text?: string) => {
    const content = (text ?? input).trim();
    if (!content) return;
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: CopilotMessage = {
      id: `m-u-${Date.now()}`,
      role: 'user',
      content,
      language,
      timestamp: now,
    };
    const botMsg: CopilotMessage = {
      id: `m-a-${Date.now() + 1}`,
      role: 'assistant',
      content: generateReply(content, language),
      language,
      timestamp: now,
    };
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput('');
  };

  if (!copilotOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0B2F24]/30 backdrop-blur-[1px] no-print">
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-elevated border-l border-[#D1D5DB] cl-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2E8E4] bg-[#0B2F24] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#124234] text-[#A7F3D0]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight">Carbon Copilot</div>
              <div className="text-[11px] text-[#A7F3D0]/85">Multilingual MSME Assistant</div>
            </div>
          </div>
          <button
            onClick={() => setCopilotOpen(false)}
            className="rounded-lg p-1.5 text-white/75 hover:bg-white/10 hover:text-white"
            aria-label="Close Copilot"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Language Toggle */}
        <div className="flex items-center justify-between border-b border-[#E2E8E4] bg-[#F8FAF7] px-5 py-2.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <Globe className="h-3.5 w-3.5 text-[#155E3B]" />
            Language
          </div>
          <div className="flex rounded-lg border border-[#D1D5DB] bg-white p-0.5">
            {(['en', 'hi', 'mr'] as LanguageCode[]).map((code) => (
              <button
                key={code}
                onClick={() => setLanguage(code)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  language === code
                    ? 'bg-[#155E3B] text-white'
                    : 'text-[#475569] hover:text-[#0B2F24]'
                }`}
              >
                {COPILOT_PRESETS[code].label}
              </button>
            ))}
          </div>
        </div>

        {/* Disclaimer */}
        <div className="border-b border-[#EFE1BE] bg-[#FFF7E6] px-5 py-2 text-[11px] text-[#9A5B0B]">
          {preset.disclaimer}
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <div className="rounded-xl rounded-tl-sm border border-[#E2E8E4] bg-[#F8FAF7] p-3.5 text-sm leading-relaxed text-[#1F2937]">
            {preset.greeting}
          </div>

          {messages.length === 0 && (
            <div className="pt-2">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                <MessageSquareText className="h-3.5 w-3.5" />
                Quick Questions
              </div>
              <div className="flex flex-col gap-1.5">
                {preset.prompts.map((p) => (
                  <button
                    key={p}
                    onClick={() => sendMessage(p)}
                    className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-left text-xs font-medium text-[#155E3B] transition-colors hover:border-[#00A676] hover:bg-[#ECFDF5]"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'rounded-tr-sm bg-[#155E3B] text-white'
                    : 'rounded-tl-sm border border-[#E2E8E4] bg-[#F8FAF7] text-[#1F2937]'
                }`}
              >
                {m.content}
              </div>
              <span className="mt-1 text-[10px] text-[#94A3B8]">{m.timestamp}</span>
            </div>
          ))}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="border-t border-[#E2E8E4] bg-white p-4"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={preset.placeholder}
              className="cl-input flex-1"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              className="cl-btn-primary px-3.5 py-2.5"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
