(() => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const base = local ? '' : 'https://arikara-beats-api.onrender.com';
  const form = document.querySelector('#ordersAccess');
  const keyInput = document.querySelector('#ordersKey');
  const filter = document.querySelector('#ordersFilter');
  const feedback = document.querySelector('#ordersFeedback');
  const list = document.querySelector('#ordersList');
  let key = '';
  let orders = [];

  async function request(path, action) {
    const headers = { 'x-orders-key': key };
    if (action) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${base}/api/orders${path}`, {
      headers,
      method: action ? 'POST' : 'GET',
      body: action ? JSON.stringify({ action }) : undefined,
      cache: 'no-store'
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo completar la operación.');
    return data;
  }

  function button(label, handler) {
    const element = document.createElement('button');
    element.className = 'btn btn--ghost';
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', async () => {
      element.disabled = true;
      try {
        await handler();
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        element.disabled = false;
      }
    });
    return element;
  }

  async function loadOrders() {
    ({ orders } = await request(''));
    render();
  }

  function render() {
    list.replaceChildren();
    for (const order of orders.filter((entry) => !filter.value || entry.status === filter.value)) {
      const card = document.createElement('article');
      card.className = 'card cart-summary';
      const heading = document.createElement('h2');
      const total = new Intl.NumberFormat('es-ES', { style: 'currency', currency: order.currency || 'EUR' }).format(order.total);
      heading.textContent = `${order.id} · ${total}`;
      const status = document.createElement('p');
      status.textContent = `${order.status} · ${order.paymentMethod} · ${order.customerEmail}`;
      const details = document.createElement('p');
      const endpoint = `/${encodeURIComponent(order.id)}`;
      card.append(heading, status, button('Ver detalle', async () => {
        const { order: detail } = await request(endpoint);
        details.textContent = [
          detail.customer?.name,
          detail.customer?.artistName,
          detail.customer?.instagram,
          detail.customer?.notes,
          ...(detail.items || []).map((item) => `${item.beatTitleSnapshot} · ${item.licenseNameSnapshot || item.licenseType}`)
        ].filter(Boolean).join(' / ');
      }), details);

      const addAction = (label, action, prompt) => card.append(button(label, async () => {
        if (!window.confirm(prompt)) return;
        const result = await request(`${endpoint}/bank-transfer`, action);
        await loadOrders();
        feedback.textContent = ['confirm', 'retry_pending'].includes(action) && !result.emailSent
          ? 'El correo sigue pendiente. Puedes reintentar desde el pedido.'
          : `Pedido ${order.id} actualizado.`;
      }));

      if (order.paymentMethod === 'bank_transfer' && order.status === 'pending_bank_transfer') {
        if (!order.pendingEmailsSent) addAction('Reintentar avisos del pedido', 'retry_pending', '¿Reintentar los avisos pendientes?');
        addAction('Confirmar abono', 'confirm', `¿Has comprobado en Revolut el abono de ${total} para ${order.id}?`);
        addAction('Cancelar pedido', 'cancel', `¿Cancelar el pedido pendiente ${order.id}?`);
      }
      if (order.paymentMethod === 'bank_transfer' && order.status === 'paid_pending_delivery') {
        if (!order.paymentEmailSent) addAction('Reintentar confirmación por correo', 'confirm', '¿Reintentar el correo de pago confirmado?');
        addAction('Registrar entrega', 'delivered', '¿Ya has enviado manualmente el beat y la licencia?');
      }
      list.append(card);
    }
    if (!list.children.length) list.textContent = 'No hay pedidos con este filtro.';
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    key = keyInput.value;
    keyInput.value = '';
    list.replaceChildren();
    orders = [];
    try {
      await loadOrders();
      feedback.textContent = 'Pedidos cargados.';
    } catch (error) {
      key = '';
      feedback.textContent = error.message;
    }
  });
  filter.addEventListener('change', render);
})();
