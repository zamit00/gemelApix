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

// ===== שליחת טופס הייעוץ =====
// האתר סטטי (GitHub Pages) ולכן השליחה נעשית דרך FormSubmit, שמעביר כל פנייה במייל.
// בפנייה הראשונה FormSubmit שולח מייל אימות לכתובת היעד — יש ללחוץ על הקישור בו פעם אחת.
const CONSULTATION_EMAIL = 'hagayzach@gmail.com';
const CONSULTATION_ENDPOINT = `https://formsubmit.co/ajax/${CONSULTATION_EMAIL}`;
const CONSULTATION_TIMEOUT_MS = 15000;

function consultationNotify(icon, title, html) {
    if (window.Swal) {
        return Swal.fire({ icon, title, html, confirmButtonText: 'אישור', width: 'clamp(300px, 92vw, 520px)' });
    }
    alert(title + '\n' + String(html).replace(/<[^>]+>/g, ''));
    return Promise.resolve();
}

function readConsultationForm(form) {
    const value = id => (form.querySelector('#' + id)?.value || '').trim();
    return { fullName: value('fullName'), phoneNumber: value('phoneNumber'), email: value('email'), message: value('message') };
}

async function sendConsultationRequest(data) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONSULTATION_TIMEOUT_MS);
    try {
        const response = await fetch(CONSULTATION_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({
                _subject: `פנייה חדשה לייעוץ מהאתר — ${data.fullName}`,
                _template: 'table',
                _captcha: 'false',
                ...(data.email ? { _replyto: data.email } : {}),
                'שם מלא': data.fullName,
                'טלפון': data.phoneNumber,
                'אימייל': data.email || '—',
                'הודעה': data.message || '—',
                'נשלח מהעמוד': document.title + ' — ' + location.pathname,
            }),
            signal: controller.signal,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || String(result.success) !== 'true') {
            throw new Error(result.message || `HTTP ${response.status}`);
        }
    } finally {
        clearTimeout(timer);
    }
}

function consultationMailtoLink(data) {
    const body = `שם מלא: ${data.fullName}\nטלפון: ${data.phoneNumber}\nאימייל: ${data.email || '—'}\n\n${data.message || ''}`;
    return `mailto:${CONSULTATION_EMAIL}?subject=${encodeURIComponent('פנייה לייעוץ פנסיוני')}&body=${encodeURIComponent(body)}`;
}

// מאזין אחד ברמת המסמך — עובד גם כשהטופס נטען מאוחר יותר (fetch של consultation-form.html)
document.addEventListener('submit', async function(e) {
    const form = e.target;
    if (!form || form.id !== 'consultationForm') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (form.dataset.sending === 'true') return;

    const data = readConsultationForm(form);
    const button = form.querySelector('button[type="submit"]');
    const originalLabel = button ? button.innerHTML : '';
    form.dataset.sending = 'true';
    if (button) { button.disabled = true; button.innerHTML = '⏳ שולח...'; }

    try {
        await sendConsultationRequest(data);
        closeConsultationForm();
        consultationNotify('success', 'תודה! פנייתך נשלחה', '<p dir="rtl">ניצור איתך קשר בהקדם.</p>');
    } catch (error) {
        console.error('שליחת טופס הייעוץ נכשלה:', error);
        if (window.Swal) {
            consultationNotify('error', 'לא הצלחנו לשלוח את הפנייה',
                `<p dir="rtl">אפשר לנסות שוב בעוד רגע, או <a href="${consultationMailtoLink(data)}">לשלוח לנו מייל ישירות</a>.</p>`);
        } else if (confirm('לא הצלחנו לשלוח את הפנייה.\nלפתוח הודעת מייל מוכנה עם הפרטים שמילאת?')) {
            window.location.href = consultationMailtoLink(data);
        }
    } finally {
        delete form.dataset.sending;
        if (button) { button.disabled = false; button.innerHTML = originalLabel; }
    }
}, true);

