import figlet from 'figlet';
import chalk from 'chalk';

export default function showBanner() {
  console.log(
    chalk.greenBright(
      figlet.textSync('SN   Dev   Tools', {
        font: 'Standard',
        horizontalLayout: 'default',
        verticalLayout: 'default'
      })
    )
  );
}

// import figlet from 'figlet';
// import chalk from 'chalk';

// export default function showBanner() {
//   const bannerText = figlet.textSync('snDevTools', {
//     font: 'Standard',
//     horizontalLayout: 'default',
//     verticalLayout: 'default'
//   });

//   const colored = bannerText
//     .split('\n')
//     .map(line =>
//       line
//         .split('')
//         .map(char => (char === ' ' ? ' ' : chalk.hex('#39FF14')(char))) // only color non-space chars
//         .join('')
//     )
//     .join('\n');

//   console.log(colored);
// }
