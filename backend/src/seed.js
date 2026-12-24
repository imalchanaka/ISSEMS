import mongoose from 'mongoose';
import {Branch,connect,Department,User} from './models.js';
import {hashPassword} from './http.js';

if(process.env.NODE_ENV!=='development')throw new Error('Sample data is for development only');
const passwordHash=await hashPassword(process.env.DEMO_PASSWORD);
await connect(process.env.MONGODB_URI);
try {
  const department=await Department.findOneAndUpdate({name:'Operations'},{$setOnInsert:{designations:['Operations Officer','Branch Manager']}},{new:true,upsert:true});
  for(const [code,city] of [['CMB','Colombo'],['KDY','Kandy']]){
    const branch=await Branch.findOneAndUpdate({code},{$setOnInsert:{name:`${city} Office`,opening:'08:30',closing:'17:00',grace:10,days:[1,2,3,4,5]}},{new:true,upsert:true});
    for(const [role,designation] of [['employee','Operations Officer'],['manager','Branch Manager']]){
      const email=`${role}.${code.toLowerCase()}@example.test`;
      await User.updateOne({email},{$setOnInsert:{employeeCode:`${code}-${role}`,name:`${city} ${designation}`,passwordHash,role,
        branch:branch._id,department:department._id,designation,status:'active'}},{upsert:true});
    }
  }
  console.log('Created example.test employee and manager accounts for Colombo and Kandy.');
} finally { await mongoose.disconnect(); }
