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
          'bg-[#665395] dark:bg-[#D0BCFF] active:bg-[#665395]/90 dark:active:bg-[#D0BCFF]/90 shadow-sm shadow-black/5',
          Platform.select({ web: 'hover:bg-[#665395]/90 dark:hover:bg-[#D0BCFF]/90' })
        ),
        destructive: cn(
          'bg-[#BA1A1A] dark:bg-[#FFB4AB] active:bg-[#BA1A1A]/90 dark:active:bg-[#FFB4AB]/90 shadow-sm shadow-black/5',
          Platform.select({
            web: 'hover:bg-[#BA1A1A]/90 dark:hover:bg-[#FFB4AB]/90',
          })
        ),
        outline: cn(
          'border-[#F3E5D6] dark:border-[#31291E] bg-white dark:bg-[#261E14] active:bg-[#F6E6D5] dark:active:bg-[#3C3328] border shadow-sm shadow-black/5',
          Platform.select({
            web: 'hover:bg-[#F6E6D5] dark:hover:bg-[#3C3328]',
          })
        ),
        secondary: cn(
          'bg-[#F6E6D5] dark:bg-[#3C3328] active:bg-[#F6E6D5]/80 dark:active:bg-[#3C3328]/80 shadow-sm shadow-black/5',
          Platform.select({ web: 'hover:bg-[#F6E6D5]/80 dark:hover:bg-[#3C3328]/80' })
        ),
        ghost: cn(
          'active:bg-[#F6E6D5] dark:active:bg-[#3C3328]',
          Platform.select({ web: 'hover:bg-[#F6E6D5] dark:hover:bg-[#3C3328]' })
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
        default: 'text-[#FFFFFF] dark:text-[#191209]',
        destructive: 'text-white',
        outline: cn(
          'text-[#221A10] dark:text-[#F0E0CF] group-active:text-[#221A10] dark:group-active:text-[#FFFFFF]',
          Platform.select({ web: 'group-hover:text-[#221A10] dark:group-hover:text-[#FFFFFF]' })
        ),
        secondary: 'text-[#221A10] dark:text-[#F0E0CF]',
        ghost: 'text-[#221A10] dark:text-[#F0E0CF] group-active:text-[#221A10] dark:group-active:text-[#FFFFFF]',
        link: cn(
          'text-[#221A10] dark:text-[#F0E0CF] group-active:underline',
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
