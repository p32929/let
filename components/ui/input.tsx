import { cn } from '@/lib/utils';
import { Platform, TextInput, type TextInputProps } from 'react-native';

function Input({
  className,
  placeholderClassName,
  ...props
}: TextInputProps & React.RefAttributes<TextInput>) {
  return (
    <TextInput
      className={cn(
        'border-[#F3E5D6] dark:border-[#31291E] bg-white dark:bg-[#3C3328]/30 text-[#221A10] dark:text-[#F0E0CF] flex h-10 w-full min-w-0 flex-row items-center rounded-md border px-3 py-1 text-base leading-5 shadow-sm shadow-black/5 sm:h-9',
        props.editable === false &&
          cn(
            'opacity-50',
            Platform.select({ web: 'disabled:pointer-events-none disabled:cursor-not-allowed' })
          ),
        Platform.select({
          web: cn(
            'placeholder:text-[#534432] dark:placeholder:text-[#85745F] selection:bg-[#665395] dark:selection:bg-[#FFF8F4] selection:text-[#FFFFFF] dark:selection:text-[#221A10] outline-none transition-[color,box-shadow] md:text-sm',
            'focus-visible:border-[#665395] dark:focus-visible:border-[#85745F] focus-visible:ring-[#665395]/40 dark:focus-visible:ring-[#D0BCFF]/40 focus-visible:ring-[3px]',
            'aria-invalid:ring-[#ef4444]/20 dark:aria-invalid:ring-[#BA1A1A]/40 aria-invalid:border-[#BA1A1A] dark:aria-invalid:border-[#BA1A1A]'
          ),
          native: 'placeholder:text-[#534432]/50 dark:placeholder:text-[#85745F]/50',
        }),
        className
      )}
      {...props}
    />
  );
}

export { Input };
