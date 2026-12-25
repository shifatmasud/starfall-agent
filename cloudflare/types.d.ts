// Minimal Workers types (avoids a dependency for a few names).
interface DurableObjectStub { fetch(input:string|Request,init?:RequestInit):Promise<Response> }
interface DurableObjectNamespace { idFromName(name:string):unknown; get(id:unknown):DurableObjectStub }
interface SqlStorageCursor { toArray():Record<string,unknown>[] }
interface DurableObjectState {
  waitUntil(p:Promise<unknown>):void;
  storage:{
    sql:{ exec(query:string,...bindings:unknown[]):SqlStorageCursor };
    transactionSync<T>(fn:()=>T):T;
    getAlarm():Promise<number|null>;
    setAlarm(at:number):Promise<void>;
  };
}
interface ScheduledEvent { cron:string; scheduledTime:number }
interface ExecutionContext { waitUntil(p:Promise<unknown>):void }
