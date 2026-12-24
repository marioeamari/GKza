import{i as e}from"./utils-BEGE4JGU.js";import{t}from"./files-Dy6I764k.js";import{d as n,h as r,m as i,u as a}from"./orcamentos-DlS2u5uE.js";var o=e(`printer`,[[`path`,{d:`M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2`,key:`143wyd`}],[`path`,{d:`M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6`,key:`1itne7`}],[`rect`,{x:`6`,y:`14`,width:`12`,height:`8`,rx:`1`,key:`1ue0tg`}]]);function s(e){return String(e).replace(/&/g,`&amp;`).replace(/</g,`&lt;`).replace(/>/g,`&gt;`).replace(/"/g,`&quot;`).replace(/'/g,`&#39;`)}function c(e){let o=r(e),c=i(o.expand?.canais_comparados),l=Array.isArray(o.expand?.itens)?o.expand.itens:[],u=o.totais_por_canal&&typeof o.totais_por_canal==`object`&&!Array.isArray(o.totais_por_canal)?o.totais_por_canal:{},d=e=>a(e),f=o.expand?.tema,p=f&&typeof f.foto==`string`&&f.foto.trim()!==``?t(f,f.foto):``,m=l.find(e=>e.imagem_anexo||e.foto_url||!!e.expand?.modelo?.foto||Array.isArray(e.composicao)&&e.composicao.some(e=>e.foto_url||e.imagem_anexo)),h=m?m.imagem_anexo?t(m,m.imagem_anexo):m.foto_url||(m.expand?.modelo?.foto?t(m.expand.modelo,m.expand.modelo.foto):m.composicao?.find(e=>e.foto_url||e.imagem_anexo)?.foto_url)||``:``,g=p||h,_=l.map((e,r)=>{let i=e.tipo_item===`personalizado`,a=e.expand?.modelo?.foto?t(e.expand.modelo,e.expand.modelo.foto):``,o=(e.imagem_anexo?t(e,e.imagem_anexo):``)||e.foto_url||a,s=(Array.isArray(e.composicao)?e.composicao:[]).map(n=>n.foto_url||(n.imagem_anexo?t(e,n.imagem_anexo):``)).filter(e=>!!(e&&e!==o)),l=c.map(t=>{let r=e.precos_canais?.[t.id],i=r?.preco_unitario||0,a=r?.preco_cheio,o=a!==void 0&&a>0?a:Math.round(i*e.quantidade*100)/100,s=r?.preco_final!==void 0&&Number(r.preco_final)>=0?Number(r.preco_final):o,c=Number(r?.desconto_pct)||0,l=Number(r?.valor_desconto)||0,u=e.fretes_canais?.[t.id],d=Number(u?.valor_frete)||0,f=u?.modo_frete||`pago_pelo_cliente`,p=``;f===`frete_gratis`?p=`<div style="font-size: 11px; color: #059669; font-weight: 600;">Frete: Grátis</div>`:d>0&&(p=`<div style="font-size: 11px; color: #df5830;">+ Frete: ${n(d)} (pago pelo cliente)</div>`);let m=``;return c>0&&(m=`<div style="font-size: 10px; color: #d97706; font-weight: bold;">${c}% off (-${n(l)})</div>`),`
            <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: right; font-size: 13px;">
              <div><strong>${n(s)}</strong></div>
              <div style="font-size: 11px; color: #6b7280;">(${n(i)}/un)</div>
              ${m}
              ${p}
            </td>
          `}).join(``);return`
        <tr style="background-color: ${r%2==0?`#ffffff`:`#f9fafb`};">
          <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; font-size: 13px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              ${o?`<img src="${o}" alt="${e.modelo_nome}" style="width: 36px; height: 36px; object-fit: cover; border-radius: 4px; border: 1px solid #e5e7eb; flex-shrink: 0;" />`:``}
              <div>
                <div>
                  <strong>${e.modelo_nome}</strong>
                  ${e.modelo_codigo?`<span style="font-size: 11px; color: #6b7280; margin-left: 4px;">(${e.modelo_codigo})</span>`:``}
                  <span style="font-size: 9px; padding: 1px 4px; border-radius: 3px; margin-left: 4px; ${i?`background: #ede9fe; color: #6d28d9;`:`background: #dcfce7; color: #15803d;`}">
                    ${i?`Personalizado`:`Cadastrado`}
                  </span>
                </div>
                ${e.descricao?`<div style="font-size: 11px; color: #4b5563; font-style: italic; margin-top: 1px;">${e.descricao}</div>`:``}
                ${e.tema_nome||e.cor?`<div style="font-size: 11px; color: #4b5563; margin-top: 2px;">
                        ${e.tema_nome?`Tema: <strong>${e.tema_nome}</strong>`:``}
                        ${e.cor?` &bull; Cor: <strong>${e.cor}</strong>`:``}
                      </div>`:``}
                ${Array.isArray(e.composicao)&&e.composicao.length>0?`<div style="font-size: 11px; color: #4b5563; margin-top: 4px; padding-top: 3px; border-top: 1px dashed #e5e7eb;">
                        <span style="font-weight: 600; color: #6b7280; font-size: 10px; text-transform: uppercase;">Composição do Kit:</span>
                        <div style="margin-top: 2px;">
                          ${e.composicao.map(n=>{let r=n.foto_url||(n.imagem_anexo?t(e,n.imagem_anexo):``);return`
                                  <span style="display: inline-flex; align-items: center; gap: 4px; background: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 3px; padding: 1px 5px; font-size: 10px; margin-right: 4px; margin-bottom: 2px;">
                                    ${r?`<img src="${r}" alt="${n.modelo_nome||`Item`}" style="width: 16px; height: 16px; object-fit: cover; border-radius: 2px;" />`:``}
                                    <span><strong>${n.quantidade}x</strong> ${n.modelo_nome||n.descricao||`Item`}${n.tema_nome?` (${n.tema_nome})`:``}</span>
                                  </span>
                                `}).join(``)}
                        </div>
                      </div>`:``}
                ${s.length>0?`<div style="display: flex; gap: 4px; margin-top: 4px; align-items: center;">
                        <span style="font-size: 9px; color: #6b7280; text-transform: uppercase;">Fotos do Item:</span>
                        ${s.slice(0,5).map(e=>`<img src="${e}" alt="Foto adicional" style="width: 24px; height: 24px; object-fit: cover; border-radius: 3px; border: 1px solid #e5e7eb;" />`).join(``)}
                      </div>`:``}
              </div>
            </div>
          </td>
          <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: center; font-size: 13px; font-weight: bold;">
            ${e.quantidade}
          </td>
          ${l}
        </tr>
      `}).join(``),v=c.map(e=>{let t=u[e.id],r=t?.total_fretes||0,i=t?.total_itens||0,a=t?.total_geral||0,o=l.some(t=>t.fretes_canais?.[e.id]?.modo_frete===`frete_gratis`);return`
      <td style="padding: 10px; border-top: 2px solid #111827; text-align: right; font-size: 14px;">
        <div style="font-size: 11px; color: #6b7280;">Itens: ${n(i)}</div>
        ${r>0?`<div style="font-size: 11px; color: #df5830;">Frete: ${n(r)} (pago pelo cliente)</div>`:``}
        ${r===0&&o?`<div style="font-size: 11px; color: #059669; font-weight: 600;">Frete: Grátis</div>`:``}
        <div style="font-size: 16px; font-weight: bold; color: #df5830; margin-top: 2px;">
          ${n(a)}
        </div>
      </td>
    `}).join(``),y=Array.isArray(o.fretes)?o.fretes:[],b=``;return y.length>0&&(b=`
      <div style="margin-top: 20px; margin-bottom: 20px; background-color: #f9fafb; padding: 14px; border-radius: 8px; border: 1px solid #e5e7eb;">
        <h3 style="margin: 0 0 10px 0; font-size: 13px; text-transform: uppercase; color: #111827; letter-spacing: 0.5px;">
          Opções de Frete & Entrega (Escolha do Cliente)
        </h3>
        <p style="margin: 0 0 12px 0; font-size: 11px; color: #6b7280;">
          Confira abaixo as opções de envio disponíveis com prazos, valores de frete e o valor final total (produtos + frete):
        </p>
        ${y.map((e,t)=>{let r=s(e.transportadora||`Transportadora`),i=e.prazo?` (${e.prazo})`:``,a=Number(e.valor)||0,o=c.map(e=>{let t=u[e.id]?.total_itens||0,r=Math.round((t+a)*100)/100;return`
              <div style="font-size: 12px; margin-top: 3px;">
                <span style="color: #4b5563;">${e.nome}:</span> <strong>${n(r)}</strong>
                <span style="font-size: 10px; color: #6b7280;">(${n(t)} produtos + ${n(a)} frete)</span>
              </div>
            `}).join(``);return`
          <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 6px; padding: 10px 14px; margin-bottom: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px dashed #e5e7eb; padding-bottom: 4px;">
              <span style="font-size: 13px; font-weight: bold; color: #111827;">
                ${t+1}. Frete ${r}${i}
              </span>
              <span style="font-size: 13px; font-weight: 800; color: #df5830;">
                ${n(a)}
              </span>
            </div>
            <div style="margin-top: 6px;">
              <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">
                Total a pagar com esta opção:
              </div>
              ${o}
            </div>
          </div>
        `}).join(``)}
      </div>
    `),`
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8">
      <title>Orçamento ${o.codigo} - ERP GKza</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 15mm;
        }
        body {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          color: #1f2937;
          background: #fff;
          margin: 0;
          padding: 20px;
          line-height: 1.4;
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          border-bottom: 3px solid #df5830;
          padding-bottom: 15px;
          margin-bottom: 20px;
        }
        .logo-area h1 {
          margin: 0;
          font-size: 24px;
          font-weight: 800;
          color: #df5830;
          letter-spacing: -0.5px;
        }
        .logo-area p {
          margin: 2px 0 0 0;
          font-size: 13px;
          color: #4b5563;
        }
        .orc-meta {
          text-align: right;
        }
        .orc-codigo {
          font-size: 18px;
          font-weight: bold;
          color: #111827;
        }
        .orc-data {
          font-size: 12px;
          color: #6b7280;
        }
        .grid-info {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 15px;
          margin-bottom: 25px;
          background-color: #f9fafb;
          padding: 15px;
          border-radius: 8px;
          border: 1px solid #e5e7eb;
        }
        .info-block h3 {
          margin: 0 0 4px 0;
          font-size: 11px;
          text-transform: uppercase;
          color: #6b7280;
          letter-spacing: 0.5px;
        }
        .info-block p {
          margin: 0;
          font-size: 14px;
          font-weight: 600;
          color: #111827;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 20px;
        }
        th {
          background-color: #f3f4f6;
          padding: 8px;
          font-size: 12px;
          text-align: left;
          color: #374151;
          font-weight: bold;
          border-bottom: 2px solid #d1d5db;
        }
        .destaque-canais {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 15px;
          margin-top: 25px;
          margin-bottom: 25px;
        }
        .card-canal {
          border: 2px solid #e5e7eb;
          border-radius: 8px;
          padding: 15px;
          background: #fafafa;
        }
        .card-canal.highlight {
          border-color: #df5830;
          background: #fff8f6;
        }
        .card-canal-header {
          font-size: 14px;
          font-weight: bold;
          color: #111827;
          border-bottom: 1px solid #e5e7eb;
          padding-bottom: 6px;
          margin-bottom: 8px;
        }
        .card-canal-total {
          font-size: 20px;
          font-weight: 800;
          color: #df5830;
        }
        .footer {
          margin-top: 30px;
          border-top: 1px solid #e5e7eb;
          padding-top: 15px;
          font-size: 12px;
          color: #6b7280;
          display: flex;
          justify-content: space-between;
        }
        @media print {
          body {
            padding: 0;
          }
          .no-print {
            display: none;
          }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="logo-area">
          <h1>ERP GKza</h1>
          <p>Proposta Comercial & Cotação de Preços</p>
        </div>
        <div class="orc-meta">
          <div class="orc-codigo">${o.codigo}</div>
          <div class="orc-data">Data: ${d(o.data_orcamento)}</div>
          ${o.validade_data?`<div class="orc-data" style="color: #df5830; font-weight: bold;">Validade: ${d(o.validade_data)}</div>`:``}
        </div>
      </div>

      ${g?`
        <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 18px; padding: 10px 14px; background: #fff8f6; border: 1px solid #fed7aa; border-radius: 8px;">
          <img src="${g}" alt="Destaque Tema/Modelo" style="width: 56px; height: 56px; object-fit: cover; border-radius: 6px; border: 1px solid #fdba74; flex-shrink: 0;" />
          <div>
            <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; color: #df5830; letter-spacing: 0.5px;">Destaque Tema/Modelo</div>
            <div style="font-size: 14px; font-weight: bold; color: #111827;">${o.tema_nome?`Tema Selecionado: ${o.tema_nome}`:o.titulo||`Tema e Modelo`}</div>
            ${o.cor?`<div style="font-size: 11px; color: #4b5563;">Variação / Cor: <strong>${o.cor}</strong></div>`:``}
          </div>
        </div>
      `:``}

      <div class="grid-info">
        <div class="info-block">
          <h3>Cliente</h3>
          <p>${o.cliente_nome}</p>
          ${o.cliente_whatsapp?`<div style="font-size: 12px; color: #4b5563;">WhatsApp: ${o.cliente_whatsapp}</div>`:``}
        </div>
        <div class="info-block">
          <h3>Detalhes do Pedido</h3>
          <p>${o.titulo||`Cotação Personalizada`}</p>
          <div style="font-size: 12px; color: #4b5563;">
            ${l.length} ${l.length===1?`item`:`itens`} no orçamento
          </div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Item / Modelo</th>
            <th style="text-align: center; width: 60px;">Qtd</th>
            ${c.map(e=>`<th style="text-align: right;">${e.nome}</th>`).join(``)}
          </tr>
        </thead>
        <tbody>
          ${_}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="2" style="padding: 10px; border-top: 2px solid #111827; font-weight: bold; font-size: 14px;">
              TOTAL POR CANAL
            </td>
            ${v}
          </tr>
        </tfoot>
      </table>

      ${b}

      ${o.observacoes?`
        <div style="margin-top: 15px; padding: 12px; background: #fffbeb; border: 1px solid #fef3c7; border-radius: 6px; font-size: 12px;">
          <strong>Observações:</strong> ${o.observacoes}
        </div>
      `:``}

      <div class="footer">
        <div>Documento gerado automaticamente pelo sistema ERP GKza.</div>
        <div>${o.validade_data?`Proposta válida até ${d(o.validade_data)}`:``}</div>
      </div>

      <script>
        window.onload = function() {
          window.print();
        };
      <\/script>
    </body>
    </html>
  `}function l(e){let t=c(e),n=window.open(``,`_blank`,`width=850,height=1000`);if(n)n.document.open(),n.document.write(t),n.document.close();else{let e=document.createElement(`iframe`);e.style.position=`fixed`,e.style.right=`0`,e.style.bottom=`0`,e.style.width=`0`,e.style.height=`0`,e.style.border=`0`,document.body.appendChild(e);let n=e.contentWindow?.document;n&&(n.open(),n.write(t),n.close())}}export{o as n,l as t};