import { TextClassContext } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';
import { Platform, Pressable } from 'react-native';

const buttonVariants = cva(
  cn(
    'group shrink-0 flex-row items-center justify-center gap-2 rounded-md shadow-none',
    Platform.select({
      web: "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive whitespace-nowrap outline-none transition-all focus-visible:ring-[3px] disabled:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    })
  ),
  {
    variants: {
      variant: {
        default: cn(
          'bg-[#4F46E5] dark:bg-[#8B8CF8] active:bg-[#4F46E5]/90 dark:active:bg-[#8B8CF8]/90 shadow-sm shadow-black/5',
          Platform.select({ web: 'hover:bg-[#4F46E5]/90 dark:hover:bg-[#8B8CF8]/90' })
        ),
        destructive: cn(
          'bg-[#DC2626] dark:bg-[#F87171] active:bg-[#DC2626]/90 dark:active:bg-[#F87171]/90 shadow-sm shadow-black/5',
          Platform.select({
            web: 'hover:bg-[#DC2626]/90 dark:hover:bg-[#F87171]/90',
          })
        ),
        outline: cn(
          'border-[#E2E5EC] dark:border-[#252B3A] bg-white dark:bg-[#141822] active:bg-[#EEF0F5] dark:active:bg-[#1C2130] border shadow-sm shadow-black/5',
          Platform.select({
            web: 'hover:bg-[#EEF0F5] dark:hover:bg-[#1C2130]',
          })
        ),
        secondary: cn(
          'bg-[#EEF0F5] dark:bg-[#1C2130] active:bg-[#EEF0F5]/80 dark:active:bg-[#1C2130]/80 shadow-sm shadow-black/5',
          Platform.select({ web: 'hover:bg-[#EEF0F5]/80 dark:hover:bg-[#1C2130]/80' })
        ),
        ghost: cn(
          'active:bg-[#EEF0F5] dark:active:bg-[#1C2130]',
          Platform.select({ web: 'hover:bg-[#EEF0F5] dark:hover:bg-[#1C2130]' })
        ),
        link: '',
      },
      size: {
        default: cn('h-10 px-4 py-2 sm:h-9', Platform.select({ web: 'has-[>svg]:px-3' })),
        sm: cn('h-9 gap-1.5 rounded-md px-3 sm:h-8', Platform.select({ web: 'has-[>svg]:px-2.5' })),
        lg: cn('h-11 rounded-md px-6 sm:h-10', Platform.select({ web: 'has-[>svg]:px-4' })),
        icon: 'h-10 w-10 sm:h-9 sm:w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

const buttonTextVariants = cva(
  cn(
    'text-foreground text-sm font-medium',
    Platform.select({ web: 'pointer-events-none transition-colors' })
  ),
  {
    variants: {
      variant: {
        default: 'text-[#FFFFFF] dark:text-[#0B0E14]',
        destructive: 'text-white',
        outline: cn(
          'text-[#121826] dark:text-[#ECEFF6] group-active:text-[#121826] dark:group-active:text-[#FFFFFF]',
          Platform.select({ web: 'group-hover:text-[#121826] dark:group-hover:text-[#FFFFFF]' })
        ),
        secondary: 'text-[#121826] dark:text-[#ECEFF6]',
        ghost: 'text-[#121826] dark:text-[#ECEFF6] group-active:text-[#121826] dark:group-active:text-[#FFFFFF]',
        link: cn(
          'text-[#121826] dark:text-[#ECEFF6] group-active:underline',
          Platform.select({ web: 'underline-offset-4 hover:underline group-hover:underline' })
        ),
      },
      size: {
        default: '',
        sm: '',
        lg: '',
        icon: '',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

type ButtonProps = React.ComponentProps<typeof Pressable> &
  React.RefAttributes<typeof Pressable> &
  VariantProps<typeof buttonVariants>;

function Button({ className, variant, size, ...props }: ButtonProps) {
  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant, size })}>
      <Pressable
        className={cn(props.disabled && 'opacity-50', buttonVariants({ variant, size }), className)}
        role="button"
        {...props}
      />
    </TextClassContext.Provider>
  );
}

export { Button, buttonTextVariants, buttonVariants };
export type { ButtonProps };
