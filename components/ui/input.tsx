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
        'border-[#E2E5EC] dark:border-[#252B3A] bg-white dark:bg-[#1C2130]/30 text-[#121826] dark:text-[#ECEFF6] flex h-10 w-full min-w-0 flex-row items-center rounded-md border px-3 py-1 text-base leading-5 shadow-sm shadow-black/5 sm:h-9',
        props.editable === false &&
          cn(
            'opacity-50',
            Platform.select({ web: 'disabled:pointer-events-none disabled:cursor-not-allowed' })
          ),
        Platform.select({
          web: cn(
            'placeholder:text-[#566074] dark:placeholder:text-[#8A92A3] selection:bg-[#4F46E5] dark:selection:bg-[#F5F6FA] selection:text-[#FFFFFF] dark:selection:text-[#121826] outline-none transition-[color,box-shadow] md:text-sm',
            'focus-visible:border-[#4F46E5] dark:focus-visible:border-[#8A92A3] focus-visible:ring-[#4F46E5]/40 dark:focus-visible:ring-[#8B8CF8]/40 focus-visible:ring-[3px]',
            'aria-invalid:ring-[#ef4444]/20 dark:aria-invalid:ring-[#dc2626]/40 aria-invalid:border-[#DC2626] dark:aria-invalid:border-[#dc2626]'
          ),
          native: 'placeholder:text-[#566074]/50 dark:placeholder:text-[#8A92A3]/50',
        }),
        className
      )}
      {...props}
    />
  );
}

export { Input };
