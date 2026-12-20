(() => {
  const form = document.querySelector('#tourInquiryForm');
  if (!form) return;
  const arrival = form.elements.arrival;
  const now = new Date();
  arrival.min = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  document.querySelectorAll('[data-package]').forEach(button => {
    button.addEventListener('click', () => {
      form.elements.package.value = button.dataset.package;
      document.querySelector('#consulta-internacional').scrollIntoView({ behavior: 'smooth', block: 'center' });
      form.elements.region.focus({ preventScroll: true });
    });
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (!window.currentCustomer) { window.requestCustomerLogin?.(); return; }
    const fields = Object.fromEntries(new FormData(form));
    const english = document.documentElement.lang === 'en';
    const quechua = document.documentElement.lang === 'qu';
    const packageLabel = form.elements.package.selectedOptions[0].textContent.trim();
    const regionLabel = form.elements.region.selectedOptions[0].textContent.trim();
    const lines = english ? [
      'Hello Cruz de Mayo. I would like a quote for an international trip to Lima.',
      `Package: ${packageLabel}`, `Origin region: ${regionLabel}`, `Country: ${fields.country}`,
      `Departure city/airport: ${fields.origin}`, `Approximate arrival date in Lima: ${fields.arrival}`,
      `Travelers: ${fields.travellers}`, 'Please confirm round-trip international flights, guided visits, availability, and final price before I book.'
    ] : quechua ? [
      'Rimaykullayki Cruz de Mayo. Lima suyuman purinapaq chaninta tapuyta munani.',
      `Akllasqa puriy: ${packageLabel}`, `May suyumanta: ${regionLabel}`, `Suyu: ${fields.country}`,
      `Lluqsinapaq llaqta/aeropuerto: ${fields.origin}`, `Lima chayanan p’unchaw: ${fields.arrival}`,
      `Puriy runakuna: ${fields.travellers}`, 'Ida-kutiy aviones, puriykuna, kaqkuna, chanin imayna kasqanta manaraq wakichispa willay.'
    ] : [
      'Hola Cruz de Mayo. Quisiera cotizar un viaje internacional a Lima.',
      `Paquete: ${packageLabel}`, `Región de origen: ${regionLabel}`, `País: ${fields.country}`,
      `Ciudad/aeropuerto de salida: ${fields.origin}`, `Fecha aproximada de llegada a Lima: ${fields.arrival}`,
      `Viajeros: ${fields.travellers}`, 'Por favor confirma vuelos internacionales de ida y vuelta, visitas guiadas, disponibilidad y precio final antes de reservar.'
    ];
    const link = document.querySelector('#tourWhatsAppLink');
    const status = document.querySelector('#tourFormStatus');
    status.textContent = english ? 'Saving your request…' : quechua ? 'Mañakuyki waqaychasqan…' : 'Guardando tu solicitud…';
    try {
      const response = await fetch('/api/tour-inquiries', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(fields) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo guardar la solicitud.');
      lines.push(`Account: ${window.currentCustomer.username || window.currentCustomer.email}`, `Request code: ${result.inquiry.code}`, 'The agency should confirm final price and availability before payment.');
      link.href = `https://wa.me/51950838517?text=${encodeURIComponent(lines.join('\n'))}`;
      link.hidden = false;
      link.textContent = english ? 'Continue to WhatsApp ↗' : quechua ? 'WhatsAppman riway ↗' : 'Enviar consulta por WhatsApp ↗';
      status.textContent = english
        ? `Request ${result.inquiry.code} saved in your account. Open WhatsApp to send it to the agency.`
        : quechua
          ? `Mañakuy ${result.inquiry.code} yupayniykipi waqaychasqam. WhatsApp-ta kichay agencia-man apachinaykipaq.`
          : `Solicitud ${result.inquiry.code} guardada en tu cuenta. Abre WhatsApp para enviarla a la agencia.`;
    } catch (error) {
      status.textContent = error.message;
    }
  });
})();


