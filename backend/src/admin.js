import mongoose from 'mongoose';
import {connect, User} from './models.js';
import {email,hashPassword} from './http.js';

const address=email.parse(process.env.ADMIN_EMAIL);
const passwordHash=await hashPassword(process.env.ADMIN_PASSWORD);
await connect(process.env.MONGODB_URI);
try {
  if(await User.exists({role:'admin'}))throw new Error('An administrator already exists. Use the password reset workflow.');
  await User.create({employeeCode:'ADMIN-001',name:'Central Administrator',email:address,role:'admin',status:'active',passwordHash});
  console.log('Initial administrator created.');
} finally { await mongoose.disconnect(); }
