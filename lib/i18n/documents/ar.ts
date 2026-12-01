import type { DocMessages } from ".";
import { fr } from "./fr";

/**
 * The V2 documents in Arabic: the e-mails (à relire par un arabophone). The PDFs are not printed in Arabic — pdf-lib's
 * standard fonts have no Arabic glyphs and no right-to-left shaping (an embedded font and a shaping library would be
 * needed) — so `pdf` is the French catalog (lib/i18n/documents/index.ts pdfMessages; docs/architecture.md).
 */
export const ar: DocMessages = {
  mail: {
    syndic: {
      convocation: {
        subject: "{copro}: استدعاء — {title}",
        text: "مرحبًا {name}، أنتم مدعوون إلى الجمع العام « {title} » للملكية المشتركة {copro}. الاستدعاء مرفق؛ والتصويت الإلكتروني مفتوح في فضاء الملاك المشتركين إلى التاريخ المبيَّن.",
        file: "convocation.pdf",
      },
      call: {
        subject: "{copro}: طلب أداء التكاليف {label}",
        text: "مرحبًا، صدر طلب أداء التكاليف « {label} » للملكية المشتركة {copro}. حصتكم: {amount}، تؤدّى قبل {date}. التفاصيل في فضاء الملاك المشتركين.",
      },
      reminder: {
        subject: "{copro}: تذكير (المستوى {level}) — تكاليف غير مؤداة",
        text: "مرحبًا {name}، ما لم نكن مخطئين، يبقى مبلغ {amount} من تكاليف الملكية المشتركة {copro} غير مؤدى (أقدم أجل: {date}). المرجو التسوية في أقرب وقت، أو الاتصال بنا إن كان الأداء قد أُرسل. التفاصيل في فضاء الملاك المشتركين.",
      },
      access: {
        subject: "الولوج إلى الملكية المشتركة {copro}",
        text: "مرحبًا، أُضيفت الملكية المشتركة {copro} إلى فضاء الملاك المشتركين الخاص بكم. سجّلوا الدخول للاطلاع عليها.",
      },
    },
    partner: {
      hello: "مرحبًا {name}،",
      request: {
        subject: "{org} — طلب {ref}: {title}",
        body: "أحال عليكم {org} طلبًا (المرجع {ref}): {title}، يوم {date} على الساعة {time}، {persons} شخص/أشخاص.",
        action: "اقبلوه أو ارفضوه من فضاء الشركاء: {link}",
      },
      job: {
        subject: "{org} — تدخل {ref}: {title}",
        body: "يعهد إليكم {org} بتدخل لدى أحد السكان (المرجع {ref}): {title}{when}.",
        when: " يوم {date} ({window})",
        whenDay: " يوم {date}",
        action: "التفاصيل والعنوان في فضاء الشركاء: {link}",
      },
    },
  },
  pdf: fr.pdf,
};
