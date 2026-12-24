import type {ButtonHTMLAttributes} from 'react';
import {cva,type VariantProps} from 'class-variance-authority';
import {clsx} from 'clsx';
import {twMerge} from 'tailwind-merge';

const buttonVariants=cva('button',{
  variants:{variant:{default:'',secondary:'secondary'}},
  defaultVariants:{variant:'default'}
});

type Props=ButtonHTMLAttributes<HTMLButtonElement>&VariantProps<typeof buttonVariants>;

export function BaseButton({className,variant,type='button',...props}:Props){
  return <button type={type} className={twMerge(clsx(buttonVariants({variant}),className))} {...props}/>;
}
