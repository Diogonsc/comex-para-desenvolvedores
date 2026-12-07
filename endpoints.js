const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function plain(value) {
  const doc = new DOMParser().parseFromString(String(value || '').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/p>|<\/li>/gi, '\n'), 'text/html');
  return (doc.body.textContent || '').trim();
}
function description(value, fallback='Não informado no contrato.') { return h(plain(value) || fallback); }
function resolve(spec, value) {
  if (!value || !value.$ref || !value.$ref.startsWith('#/')) return value;
  return value.$ref.slice(2).split('/').reduce((a,k) => a && a[k.replace(/~1/g,'/').replace(/~0/g,'~')],spec) || value;
}
function schemaView(spec, raw, seen = [], depth = 0) {
  if (!raw) return '<p class="meta">Modelo não informado no contrato.</p>';
  const ref = raw.$ref, key = ref ? ref.split('/').pop() : '', schema = resolve(spec, raw);
  if (ref && (seen.includes(ref) || depth >= 10)) return `<p>Referência: <code>${h(ref)}</code>. Consulte o modelo na fonte oficial para continuar a expansão.</p>`;
  if (ref && schema === raw) return `<p>Referência não resolvida: <code>${h(ref)}</code>.</p>`;
  const stack = ref ? [...seen, ref] : seen;
  const type = schema.type || (schema.properties ? 'object' : schema.allOf ? 'composição' : 'não especificado');
  const constraints = [schema.format && `formato: ${schema.format}`,schema.enum && `valores: ${schema.enum.join(', ')}`,schema.minimum !== undefined && `mínimo: ${schema.minimum}`,schema.maximum !== undefined && `máximo: ${schema.maximum}`,schema.minLength !== undefined && `tamanho mínimo: ${schema.minLength}`,schema.maxLength !== undefined && `tamanho máximo: ${schema.maxLength}`,schema.pattern && `padrão: ${schema.pattern}`,schema.readOnly && 'somente leitura',schema.nullable && 'aceita null'].filter(Boolean).join(' · ');
  let output = `<div class="schema"><p><strong>${h(key || 'Modelo')}</strong> · <code>${h(type)}</code>${constraints ? ` · ${h(constraints)}` : ''}</p>${schema.description ? `<p>${description(schema.description)}</p>` : ''}`;
  for (const field of ['example','default','x-example']) if (schema[field] !== undefined) output += `<p>${h(field === 'default' ? 'Valor padrão' : 'Exemplo documentado')}: <code>${h(typeof schema[field] === 'object' ? JSON.stringify(schema[field]) : schema[field])}</code></p>`;
  if (schema.items) output += `<details><summary>Itens da lista</summary>${schemaView(spec,schema.items,stack,depth+1)}</details>`;
  if (schema.properties) {
    const required = schema.required || [];
    output += '<ul class="schema-list">'+Object.entries(schema.properties).map(([name, value]) => `<li><details><summary><code>${h(name)}</code>${required.includes(name) ? ' · obrigatório' : ''}</summary>${schemaView(spec,value,stack,depth+1)}</details></li>`).join('')+'</ul>';
  }
  for (const mode of ['allOf','oneOf','anyOf']) if (Array.isArray(schema[mode])) output += `<p>${h(mode)}:</p>`+schema[mode].map(x=>schemaView(spec,x,stack,depth+1)).join('');
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') output += `<details><summary>Propriedades adicionais</summary>${schemaView(spec,schema.additionalProperties,stack,depth+1)}</details>`;
  return output+'</div>';
}
function parameterView(spec, params) {
  if (!params.length) return '<p>Nenhum parâmetro declarado para esta operação.</p>';
  return params.map(raw => { const p=resolve(spec,raw), schema=p.schema || (p.type ? p : null); return `<details class="response"><summary><code>${h(p.name || 'Corpo')}</code> · ${h(p.in || 'local não informado')} · ${p.required?'obrigatório':'opcional ou não informado'}</summary><p>${description(p.description)}</p>${schemaView(spec,schema)}</details>`; }).join('');
}
function contentView(spec, content) {
  if (!content || !Object.keys(content).length) return '';
  return Object.entries(content).map(([media,v]) => `<details class="response"><summary>Conteúdo: <code>${h(media)}</code></summary>${v.example !== undefined ? `<p>Exemplo documentado:</p><pre>${h(JSON.stringify(v.example,null,2))}</pre>` : ''}${v.examples ? `<details><summary>Exemplos documentados</summary><pre>${h(JSON.stringify(v.examples,null,2))}</pre></details>` : ''}${schemaView(spec,v.schema)}</details>`).join('');
}
function responseView(spec, responses, produces) {
  if (!responses || !Object.keys(responses).length) return '<p>Respostas não informadas no contrato.</p>';
  return Object.entries(responses).map(([code,raw])=>{const r=resolve(spec,raw);return `<details class="response"><summary><strong>${h(code === 'default' ? 'Resposta documentada (código não especificado)' : 'HTTP '+code)}</strong> · ${description(r.description,'Sem descrição')}</summary>${r.headers ? `<h4>Cabeçalhos de resposta</h4>${parameterView(spec,Object.entries(r.headers).map(([name,v])=>({...resolve(spec,v),name,in:'header'})))}`:''}${r.schema ? `<h4>Modelo de retorno${produces.length ? ' · '+h(produces.join(', ')) : ''}</h4>${schemaView(spec,r.schema)}`:''}${contentView(spec,r.content)}${r.examples ? `<h4>Exemplos documentados</h4><pre>${h(JSON.stringify(r.examples,null,2))}</pre>`:''}${!r.schema && !r.content && !r.examples ? '<p class="meta">O contrato não fornece modelo ou exemplo para esta resposta.</p>':''}</details>`}).join('');
}
const methods = ['get','post','put','patch','delete','head','options'];
const operations = [];
CONTRATOS_OPENAPI.forEach((api, ai) => {
  const spec=api.spec;
  const base=spec.basePath || (api.name === 'CCT aquaviário' ? '/cct' : '');
  Object.entries(spec.paths || {}).forEach(([path, item]) => methods.forEach(method => { if (item[method]) operations.push({api,ai,spec,path,item,method,op:item[method],full:base+path}); }));
});
const apiSelect=document.querySelector('#api'), methodSelect=document.querySelector('#method'), search=document.querySelector('#search'), container=document.querySelector('#operations');
apiSelect.innerHTML += CONTRATOS_OPENAPI.map((a,i)=>`<option value="${i}">${h(a.name)}</option>`).join('');
function showDetails(o) {
  const op=o.op, spec=o.spec, params=[...(o.item.parameters||[]),...(op.parameters||[])];
  const consumes=op.consumes || spec.consumes || [], produces=op.produces || spec.produces || [];
  const rb=resolve(spec,op.requestBody);
  return `<div class="body"><p>${description(op.description || op.summary)}</p><p><strong>API:</strong> ${h(o.api.name)} · <a href="${h(o.api.page)}" target="_blank" rel="noopener noreferrer">documentação oficial</a> · <a href="${h(o.api.specUrl)}" target="_blank" rel="noopener noreferrer">${o.api.manual?'fonte da transcrição':'contrato original'}</a></p><p><strong>Grupo:</strong> ${h((op.tags||[]).join(', ') || 'Não informado')} · <strong>Identificador:</strong> <code>${h(op.operationId || 'Não informado')}</code>${op.deprecated?' · <strong>Descontinuado no contrato</strong>':''}</p><p><strong>Base:</strong> <code>${h(spec.basePath || (o.api.name==='CCT aquaviário'?'/cct (conforme documentação)':'Não declarada no contrato'))}</code>. O host depende do ambiente e do serviço; confira a fonte oficial.</p>${consumes.length?`<p><strong>Conteúdo aceito:</strong> ${h(consumes.join(', '))}</p>`:''}${produces.length?`<p><strong>Conteúdo retornado:</strong> ${h(produces.join(', '))}</p>`:''}<h3>Parâmetros da requisição</h3>${parameterView(spec,params)}${rb?`<h3>Corpo da requisição ${rb.required?'· obrigatório':''}</h3><p>${description(rb.description)}</p>${contentView(spec,rb.content)}`:''}<h3>Respostas documentadas</h3>${responseView(spec,op.responses,produces)}</div>`;
}
function render() {
 const term=search.value.trim().toLocaleLowerCase('pt-BR'), method=methodSelect.value;
 const results=operations.map((o,index)=>({...o,index})).filter(o=>(!apiSelect.value || String(o.ai)===apiSelect.value)&&(!method || o.method.toUpperCase()===method)&&(!term || [o.full,o.op.summary,o.op.description,(o.op.tags||[]).join(' '),o.api.name].join(' ').toLocaleLowerCase('pt-BR').includes(term)));
 document.querySelector('#count').textContent=`${results.length} de ${operations.length} operações encontradas.`;
 container.innerHTML=results.length?results.map(o=>`<details class="operation" data-operation="${o.index}"><summary><span class="method ${h(o.method.toUpperCase())}">${h(o.method.toUpperCase())}</span><code class="path">${h(o.full)}</code><span>${description(o.op.summary,'Operação sem resumo')}</span><span class="meta">${h(o.api.name)}</span></summary></details>`).join(''):'<p>Nenhuma operação encontrada para os filtros selecionados.</p>';
}
container.addEventListener('toggle', event => { const el=event.target;if (!el.matches('.operation') || !el.open || el.dataset.loaded) return; el.insertAdjacentHTML('beforeend',showDetails(operations[Number(el.dataset.operation)]));el.dataset.loaded='1'; }, true);
for(const el of [apiSelect,methodSelect,search]) el.addEventListener(el===search?'input':'change',render);
render();
