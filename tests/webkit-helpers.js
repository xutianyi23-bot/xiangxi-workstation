const check=(value,reason)=>{
 if(testErrors.length)throw Error(testErrors.join('\n'));
 if(!value)throw Error(reason+' · '+document.querySelector('#notice').textContent);
};
const action=(a,id)=>{
 const matches=[...document.querySelectorAll('#app [data-a]')].filter(el=>
  el.dataset.a===a&&(id===undefined||el.dataset.id===id)&&!el.closest('[hidden],[inert]'));
 const button=matches.find(el=>!el.disabled&&el.getClientRects().length);
 check(button,'没有可用的按钮 '+a+' '+(id??''));
 button.click();
 check(true);
};
const submit=(values={},expectedError='')=>{
 const form=document.querySelector('dialog[open] form');
 check(form,'未弹出表单');
 for(const [name,value] of Object.entries(values)){
  const input=form.elements.namedItem(name);
  check(input,'找不到字段 '+name);
  if(input.type==='checkbox')input.checked=value;
  else input.value=value;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
 }
 check(form.checkValidity(),'表单校验失败 '+form.querySelector(':invalid')?.name);
 form.requestSubmit();
 const error=form.querySelector('.formerror')?.textContent||'';
 check(expectedError?dialog.open&&error.includes(expectedError):!dialog.open,'提交失败 '+error);
};
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
const choose=(id,value)=>{
 const select=document.getElementById(id);
 check(select,'缺少选择框 '+id);
 select.value=value;
 select.dispatchEvent(new Event('change',{bubbles:true}));
 check(true);
};
