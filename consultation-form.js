// Consultation Form Functions

function openConsultationForm() {
    const modal = document.getElementById('consultationFormModal');
    if (modal) {
        modal.classList.add('show');
        document.body.style.overflow = 'hidden';
    }
}

function closeConsultationForm() {
    const modal = document.getElementById('consultationFormModal');
    if (modal) {
        modal.classList.remove('show');
        document.body.style.overflow = 'auto';
        // ניקוי הטופס
        const form = document.getElementById('consultationForm');
        if (form) {
            form.reset();
        }
    }
}

// Close modal when clicking outside
document.addEventListener('click', function(event) {
    const modal = document.getElementById('consultationFormModal');
    if (event.target === modal) {
        closeConsultationForm();
    }
});

// Close modal with Escape key
document.addEventListener('keydown', function(event) {
    if (event.key === 'Escape') {
        closeConsultationForm();
    }
});

// ===== שליחת טופס הייעוץ בוואטסאפ =====
// הטופס פותח את וואטסאפ עם הודעה מוכנה שמכילה את הפרטים שמולאו; הפונה רק לוחץ "שלח".
const CONSULTATION_WHATSAPP = '972545287184';

function readConsultationForm(form) {
    const value = id => (form.querySelector('#' + id)?.value || '').trim();
    return { fullName: value('fullName'), phoneNumber: value('phoneNumber'), email: value('email'), message: value('message') };
}

function consultationWhatsAppLink(data) {
    const lines = [
        'שלום, אני מעוניין/ת בייעוץ פנסיוני.',
        '',
        `שם: ${data.fullName}`,
        `טלפון: ${data.phoneNumber}`,
        data.email ? `אימייל: ${data.email}` : null,
        data.message ? `הודעה: ${data.message}` : null,
    ].filter(line => line !== null);
    return `https://wa.me/${CONSULTATION_WHATSAPP}?text=${encodeURIComponent(lines.join('\n'))}`;
}

// מאזין אחד ברמת המסמך — עובד גם כשהטופס נטען מאוחר יותר (fetch של consultation-form.html)
document.addEventListener('submit', function(e) {
    const form = e.target;
    if (!form || form.id !== 'consultationForm') return;
    e.preventDefault();
    e.stopImmediatePropagation();

    const url = consultationWhatsAppLink(readConsultationForm(form));
    // נפתח מתוך הלחיצה עצמה כדי שהדפדפן לא יחסום את החלון; אם נחסם — מעבר בחלון הנוכחי
    const win = window.open(url, '_blank');
    if (win) win.opener = null;
    else window.location.href = url;
    closeConsultationForm();
}, true);
