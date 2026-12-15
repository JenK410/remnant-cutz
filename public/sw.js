self.addEventListener('push',event=>{
  let message={title:'Remnant Cutz',body:'You have a new appointment update.',url:'/owner?page=pending'};
  try{if(event.data)message={...message,...event.data.json()}}catch{}
  event.waitUntil(self.registration.showNotification(message.title,{body:message.body,icon:'/images/push-icon.svg',badge:'/images/push-icon.svg',tag:'remnant-appointment',data:{url:message.url||'/owner?page=pending'}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||'/owner?page=pending',self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(windows=>{
    for(const client of windows){if(new URL(client.url).origin===self.location.origin){client.navigate(target);return client.focus()}}
    return self.clients.openWindow(target);
  }));
});
