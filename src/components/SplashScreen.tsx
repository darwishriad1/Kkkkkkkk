import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Database, 
  Users, 
  CheckCircle2, 
  Sparkles, 
  ArrowLeft, 
  LockKeyhole,
  Server,
  Activity,
  Check
} from 'lucide-react';

interface SplashScreenProps {
  onEnter: () => void;
  appName?: string;
  unitName?: string;
  userName?: string;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onEnter,
  appName = "منظومة إدارة شؤون الأفراد والسيطرة",
  unitName = "قيادة القوة البشرية والجاهزية القتالية",
  userName
}) => {
  const [progress, setProgress] = useState(0);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [isDone, setIsDone] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  // Detect current active theme
  useEffect(() => {
    const savedTheme = localStorage.getItem('theme') as 'dark' | 'light' | null;
    const isLightModeClass = document.body.classList.contains('light-mode');
    if (savedTheme === 'dark' && !isLightModeClass) {
      setTheme('dark');
    } else {
      setTheme('light');
    }
  }, []);

  const steps = [
    { title: "التحقق من صلاحيات الأمان وتأمين الجلسة", detail: "تشفير 256-bit SSL", icon: LockKeyhole },
    { title: "مزامنة قاعدة البيانات السحابية PostgreSQL", detail: "ربط الجداول الحية", icon: Database },
    { title: "تحميل سجلات القوة البشرية والتشكيلات", detail: "بيانات الضباط والأفراد", icon: Users },
    { title: "تجهيز كشوفات التمام والجاهزية الميدانية", detail: "الرصد والحراسات", icon: Activity },
    { title: "اكتمال تحميل البيانات بنجاح... مرحباً بك", detail: "فتح واجهة القيادة", icon: CheckCircle2 }
  ];

  useEffect(() => {
    const TOTAL_DURATION = 2600; // 2.6s optimized smooth pacing
    const INTERVAL = 25;
    const totalTicks = TOTAL_DURATION / INTERVAL;
    const increment = 100 / totalTicks;

    const timer = setInterval(() => {
      setProgress((prev) => {
        const next = prev + increment;
        
        if (next < 25) {
          setCurrentStepIndex(0);
        } else if (next < 50) {
          setCurrentStepIndex(1);
        } else if (next < 75) {
          setCurrentStepIndex(2);
        } else if (next < 95) {
          setCurrentStepIndex(3);
        } else {
          setCurrentStepIndex(4);
        }

        if (next >= 100) {
          clearInterval(timer);
          setTimeout(() => {
            setIsDone(true);
            setTimeout(() => {
              onEnter();
            }, 350);
          }, 300);
          return 100;
        }
        return next;
      });
    }, INTERVAL);

    return () => clearInterval(timer);
  }, [onEnter]);

  const isLight = theme === 'light';
  const CurrentIcon = steps[currentStepIndex].icon;

  return (
    <div
      onClick={onEnter}
      className={`fixed inset-0 z-[1000] font-sans flex flex-col items-center justify-between p-4 sm:p-6 select-none dir-rtl cursor-pointer transition-all duration-500 overflow-hidden ${
        isDone ? 'opacity-0 pointer-events-none scale-[1.02]' : 'opacity-100 scale-100'
      } ${
        isLight 
          ? 'bg-gradient-to-br from-[#f8fafc] via-[#f1f5f9] to-[#e2e8f0] text-slate-900' 
          : 'bg-gradient-to-br from-[#060a14] via-[#0d1629] to-[#080d1a] text-slate-100'
      }`}
      dir="rtl"
    >
      {/* Dynamic Ambient Background Glows */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className={`absolute top-[10%] left-[10%] w-[50vw] h-[50vw] max-w-[550px] max-h-[550px] rounded-full blur-[130px] transition-opacity duration-500 ${
          isLight ? 'bg-sky-200/50 opacity-90' : 'bg-blue-600/15 opacity-100'
        }`} />
        <div className={`absolute bottom-[10%] right-[10%] w-[50vw] h-[50vw] max-w-[550px] max-h-[550px] rounded-full blur-[130px] transition-opacity duration-500 ${
          isLight ? 'bg-amber-200/40 opacity-90' : 'bg-amber-500/10 opacity-100'
        }`} />
        <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[60vw] h-[60vw] max-w-[600px] max-h-[600px] rounded-full blur-[140px] transition-opacity duration-500 ${
          isLight ? 'bg-emerald-100/50 opacity-90' : 'bg-emerald-600/10 opacity-100'
        }`} />
        
        {/* Subtle geometric grid */}
        <div 
          className={`absolute inset-0 transition-opacity duration-500 ${isLight ? 'opacity-[0.03]' : 'opacity-[0.03]'}`}
          style={{
            backgroundImage: `linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)`,
            backgroundSize: '40px 40px'
          }}
        />
      </div>

      {/* Top Header Information Bar */}
      <div className="relative z-10 w-full max-w-2xl flex items-center justify-between pt-2">
        <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full backdrop-blur-xl border text-xs font-bold transition-colors shadow-sm ${
          isLight 
            ? 'bg-white/80 border-slate-200/80 text-slate-700 shadow-slate-200/50' 
            : 'bg-slate-900/80 border-white/10 text-slate-300'
        }`}>
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          <span>اتصال مشفر وآمن بالمنظومة</span>
        </div>

        <div className={`text-[11px] font-mono flex items-center gap-1.5 transition-colors ${
          isLight ? 'text-slate-500' : 'text-slate-400'
        }`}>
          <Server className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
          <span>السحابة متصلة</span>
        </div>
      </div>

      {/* Central Interactive Content Stage */}
      <div className="relative z-10 w-full max-w-lg flex flex-col items-center text-center my-auto py-6 sm:py-8">
        
        {/* Central Emblem Badge */}
        <div className="relative w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center mb-5 sm:mb-6">
          {/* Subtle Ambient Ring */}
          <div className={`absolute inset-0 rounded-3xl blur-md transition-colors ${
            isLight 
              ? 'bg-gradient-to-tr from-amber-300/40 via-emerald-300/30 to-amber-300/40 animate-pulse' 
              : 'bg-gradient-to-tr from-amber-500/30 via-emerald-500/20 to-amber-500/30 animate-pulse'
          }`} />
          
          {/* Main Crest Box */}
          <div className={`relative w-full h-full rounded-3xl backdrop-blur-2xl border flex flex-col items-center justify-center shadow-2xl overflow-hidden p-3.5 transition-all ${
            isLight
              ? 'bg-white/95 border-amber-200/90 text-amber-600 shadow-amber-900/10'
              : 'bg-slate-900/90 border-white/15 text-amber-400 shadow-black/50'
          }`}>
            <div className={`absolute inset-0 pointer-events-none ${
              isLight 
                ? 'bg-gradient-to-b from-amber-100/40 via-transparent to-emerald-100/30' 
                : 'bg-gradient-to-b from-amber-500/10 via-transparent to-emerald-500/10'
            }`} />
            <ShieldCheck className="w-12 h-12 sm:w-14 sm:h-14 drop-shadow-sm" />
            <span className={`text-[9px] sm:text-[10px] font-black tracking-wider mt-1 uppercase ${
              isLight ? 'text-amber-700' : 'text-amber-300/90'
            }`}>
              القيادة والسيطرة
            </span>
          </div>

          {/* Floating Sparkle Badge */}
          <div className={`absolute -top-1.5 -right-1.5 w-6 h-6 rounded-xl border backdrop-blur-md flex items-center justify-center shadow-sm ${
            isLight 
              ? 'bg-emerald-50 border-emerald-300 text-emerald-600' 
              : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-400'
          }`}>
            <Sparkles className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* System Title & Unit Identity */}
        <div className="space-y-1.5 mb-6 px-2">
          <h1 className={`text-2xl sm:text-3xl font-extrabold tracking-tight transition-colors ${
            isLight ? 'text-slate-900' : 'text-white'
          }`}>
            {appName}
          </h1>
          <p className={`text-xs sm:text-sm font-semibold max-w-md mx-auto leading-relaxed transition-colors ${
            isLight ? 'text-slate-600' : 'text-slate-300'
          }`}>
            {unitName}
          </p>
        </div>

        {/* Central Glassmorphic Progress Card */}
        <div className={`w-full backdrop-blur-2xl rounded-3xl p-5 sm:p-7 shadow-xl border space-y-4 sm:space-y-5 transition-all duration-300 ${
          isLight
            ? 'bg-white/90 border-slate-200/90 shadow-slate-200/60'
            : 'bg-slate-900/80 border-white/10 shadow-2xl'
        }`}>
          
          {/* Active Step Indicator & Live Percentage */}
          <div className="flex items-center justify-between gap-3 text-right">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border transition-colors ${
                isLight 
                  ? 'bg-amber-50 border-amber-200 text-amber-600 shadow-xs' 
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
              }`}>
                <CurrentIcon className="w-5 h-5" />
              </div>
              <div className="text-right truncate">
                <div className={`text-[11px] font-extrabold tracking-wide ${
                  isLight ? 'text-amber-700' : 'text-amber-400'
                }`}>
                  جاري الدخول وتحميل البيانات
                </div>
                <div className={`text-xs sm:text-sm font-bold mt-0.5 truncate transition-all duration-300 ${
                  isLight ? 'text-slate-900' : 'text-slate-100'
                }`}>
                  {steps[currentStepIndex].title}
                </div>
              </div>
            </div>

            {/* Percentage Badge */}
            <div className={`text-sm sm:text-base font-extrabold font-mono px-3 py-1 rounded-xl border shrink-0 transition-colors ${
              isLight 
                ? 'bg-amber-50 text-amber-800 border-amber-200' 
                : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
            }`}>
              {Math.min(100, Math.round(progress))}%
            </div>
          </div>

          {/* High-Contrast Smooth Progress Bar */}
          <div className={`w-full h-3 rounded-full overflow-hidden p-[2px] relative border shadow-inner ${
            isLight ? 'bg-slate-100 border-slate-200' : 'bg-slate-950/80 border-white/10'
          }`}>
            <div 
              className="h-full rounded-full transition-all duration-75 ease-linear shadow-md"
              style={{
                width: `${Math.min(100, Math.round(progress))}%`,
                background: 'linear-gradient(90deg, #d97706, #f5a623, #10b981)'
              }}
            />
          </div>

          {/* Progress Steps Indicators */}
          <div className="grid grid-cols-5 gap-1.5 pt-1">
            {steps.map((step, idx) => {
              const isPassed = idx < currentStepIndex;
              const isCurrent = idx === currentStepIndex;
              return (
                <div 
                  key={idx} 
                  className={`h-2 rounded-full transition-all duration-300 ${
                    isPassed 
                      ? 'bg-emerald-500 shadow-xs' 
                      : isCurrent 
                        ? 'bg-amber-500 animate-pulse' 
                        : (isLight ? 'bg-slate-200' : 'bg-slate-800')
                  }`}
                  title={step.title}
                />
              );
            })}
          </div>

        </div>

        {/* Skip Action Hint */}
        <div className={`mt-6 flex items-center gap-1.5 text-xs font-semibold hover:underline transition-colors cursor-pointer ${
          isLight ? 'text-slate-500 hover:text-amber-700' : 'text-slate-400 hover:text-amber-400'
        }`}>
          <span>انقر في أي مكان للمتابعة الفورية</span>
          <ArrowLeft className="w-3.5 h-3.5" />
        </div>

      </div>

      {/* Bottom Footer Note */}
      <div className={`relative z-10 w-full text-center text-xs font-medium pb-2 transition-colors ${
        isLight ? 'text-slate-500' : 'text-slate-500'
      }`}>
        نظام إدارة شؤون الأفراد والجاهزية القتالية • جميع الحقوق محفوظة © {new Date().getFullYear()}
      </div>

    </div>
  );
};

export default SplashScreen;
