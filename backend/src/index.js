import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import {pathToFileURL} from 'node:url';
import {ZodError} from 'zod';
import {accounts,directory} from './accounts.js';
import {attendance} from './attendance.js';
import {insights} from './insights.js';
import {work} from './work.js';
import {connect} from './models.js';

export function createApp(){
  const app=express(), origin=process.env.WEB_ORIGIN||'http://localhost:5173';
  app.disable('x-powered-by');
  app.use(helmet({crossOriginResourcePolicy:{policy:'same-site'}}));
  app.use(cors({origin,credentials:true}));
  app.use('/api',rateLimit({windowMs:60_000,limit:240,standardHeaders:true,legacyHeaders:false}));
  app.use('/api',(req,res,next)=>{
    const browserOrigin=req.get('Origin');
    if(!['GET','HEAD','OPTIONS'].includes(req.method) && browserOrigin && browserOrigin!==origin) {
      return res.status(403).json({message:'Origin not allowed'});
    }
    if(['POST','PUT','PATCH'].includes(req.method)&&!req.is('application/json')) {
      return res.status(415).json({message:'JSON request required'});
    }
    res.set('Cache-Control','no-store');
    next();
  });
  app.use(express.json({limit:'6mb'}),cookieParser());
  app.get('/api/health',(_req,res)=>res.json({status:'ok'}));
  app.use('/api/account',accounts);
  app.use('/api/directory',directory);
  app.use('/api/attendance',attendance);
  app.use('/api/work',work);
  app.use('/api/insights',insights);
  app.use((_req,res)=>res.status(404).json({message:'Endpoint not found'}));
  app.use((error,_req,res,_next)=>{
    if(error instanceof ZodError)return res.status(400).json({message:'Check the highlighted values',issues:error.issues.map(({path,message})=>({path,message}))});
    if(error.code===11000)return res.status(409).json({message:'A record with these details already exists'});
    if(error.name==='ValidationError'||error.name==='CastError')return res.status(400).json({message:'Invalid record data'});
    const status=Number(error.status)||500;
    if(status>=500)console.error(error);
    res.status(status).json({message:status<500?error.message:'Unexpected server error'});
  });
  return app;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET)<32)throw new Error('Set JWT_SECRET to at least 32 bytes of random data');
  await connect(process.env.MONGODB_URI);
  const app=createApp();
  app.listen(Number(process.env.PORT)||4100,'127.0.0.1',()=>console.log('Workforce360 API listening on loopback'));
}
